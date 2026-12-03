using System.Data;
using System.Security.Cryptography;
using System.Text;
using GearGrid.Data;
using GearGrid.Models;
using Microsoft.EntityFrameworkCore;

namespace GearGrid.Services;

/// <summary>
/// Order status values shared by the Renter and Provider modules.
/// </summary>
public static class OrderStatuses
{
    public const string Pending = "Pending";
    public const string Approved = "Approved";
    public const string Active = "Active";
    public const string Completed = "Completed";
    public const string Rejected = "Rejected";
    public const string Cancelled = "Cancelled";
    public const string Expired = "Expired";

    /// <summary>Statuses that hold units of equipment for their date range.</summary>
    public static readonly string[] Reserving = { Pending, Approved, Active };

    public static readonly string[] All = { Pending, Approved, Active, Completed, Rejected, Cancelled, Expired };
}

public sealed record BookingQuote(int TotalDays, decimal RentalAmount, decimal DepositAmount)
{
    public decimal TotalDue => RentalAmount + DepositAmount;
}

public sealed record BookingResult(RentalOrder? Order, string? Error)
{
    public bool Succeeded => Order is not null;
}

public sealed record BookingReviewSnapshot(
    int EquipmentId,
    int RenterUserId,
    int Quantity,
    DateTime StartDate,
    DateTime EndDate,
    int TotalDays,
    decimal DailyRate,
    decimal SecurityDeposit,
    decimal RentalAmount,
    decimal DepositAmount,
    string OrderReference,
    string ContractSnapshotText);

public class BookingService
{
    public const int MaxRentalDays = 90;
    private const string ReferenceAlphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

    private readonly ApplicationDbContext _context;

    public BookingService(ApplicationDbContext context)
    {
        _context = context;
    }

    /// <summary>
    /// Equipment a renter is allowed to see: listed by an approved company and not in maintenance.
    /// </summary>
    public IQueryable<Equipment> BookableEquipment() =>
        _context.Equipment.Where(e => e.Company.VerificationStatus == "Approved"
                                   && e.Status == "Available");

    /// <summary>Rental days are inclusive: picking up and returning on the same day is one day.</summary>
    public static int CountDays(DateTime start, DateTime end) => (end.Date - start.Date).Days + 1;

    public static BookingQuote Quote(Equipment equipment, int quantity, DateTime start, DateTime end)
    {
        var days = CountDays(start, end);
        return new BookingQuote(
            days,
            equipment.DailyRate * quantity * days,
            equipment.SecurityDeposit * quantity);
    }

    /// <summary>Returns an error message, or null when the dates and quantity are acceptable.</summary>
    public static string? ValidateRequest(DateTime start, DateTime end, int quantity, DateTime today)
    {
        if (start.Date < today.Date)
        {
            return "The start date can't be in the past.";
        }

        if (end.Date < start.Date)
        {
            return "The end date must be on or after the start date.";
        }

        if (CountDays(start, end) > MaxRentalDays)
        {
            return $"Rentals can be booked for at most {MaxRentalDays} days.";
        }

        if (quantity < 1)
        {
            return "Choose at least one unit.";
        }

        return null;
    }

    /// <summary>
    /// Orders that hold units for any day in [start, end]: unexpired Pending, Approved and Active orders.
    /// This is the single source of truth for availability; <c>Equipment.AvailableQuantity</c> is a
    /// legacy column that bookings never update, so it must not be used for availability.
    /// </summary>
    public IQueryable<RentalOrder> ReservingOrders(DateTime start, DateTime end, int? excludeOrderId = null)
    {
        var now = DateTime.UtcNow;
        var startDate = start.Date;
        var endDate = end.Date;
        return _context.RentalOrders
            .Where(o => (!excludeOrderId.HasValue || o.OrderId != excludeOrderId.Value)
                     && (o.OrderStatus == OrderStatuses.Pending
                            ? !o.ExpiresAt.HasValue || o.ExpiresAt > now
                            : o.OrderStatus == OrderStatuses.Approved || o.OrderStatus == OrderStatuses.Active)
                     && o.StartDate <= endDate
                     && o.EndDate >= startDate);
    }

    /// <summary>Units remaining for a date range after overlapping, non-expired orders are counted.</summary>
    public async Task<int> GetUnitsAvailableAsync(Equipment equipment, DateTime start, DateTime end, int? excludeOrderId = null)
    {
        var reserved = await ReservingOrders(start, end, excludeOrderId)
            .Where(o => o.EquipmentId == equipment.EquipmentId)
            .SumAsync(o => (int?)o.Quantity) ?? 0;

        return Math.Max(0, equipment.TotalQuantity - reserved);
    }

    /// <summary>Reserved units per equipment item for a date range, in one query (avoids N+1 on lists).</summary>
    public async Task<Dictionary<int, int>> GetReservedUnitsAsync(
        IReadOnlyCollection<int> equipmentIds,
        DateTime start,
        DateTime end,
        CancellationToken cancellationToken = default)
    {
        if (equipmentIds.Count == 0)
        {
            return new Dictionary<int, int>();
        }

        return await ReservingOrders(start, end)
            .Where(o => equipmentIds.Contains(o.EquipmentId))
            .GroupBy(o => o.EquipmentId)
            .Select(group => new { EquipmentId = group.Key, Reserved = group.Sum(o => o.Quantity) })
            .ToDictionaryAsync(row => row.EquipmentId, row => row.Reserved, cancellationToken);
    }

    /// <summary>
    /// The largest number of units reserved on any single day from <paramref name="fromDate"/> onward.
    /// A provider cannot lower an item's total quantity below this without breaking accepted bookings.
    /// </summary>
    public async Task<int> GetPeakReservedUnitsAsync(int equipmentId, DateTime fromDate, CancellationToken cancellationToken = default)
    {
        var orders = await ReservingOrders(fromDate, DateTime.MaxValue.Date)
            .Where(o => o.EquipmentId == equipmentId)
            .Select(o => new { o.StartDate, o.EndDate, o.Quantity })
            .ToListAsync(cancellationToken);

        // Sweep line: +quantity on the first day, -quantity the day after the last day.
        var peak = 0;
        var running = 0;
        foreach (var change in orders
                     .SelectMany(o => new[]
                     {
                         (Day: o.StartDate.Date < fromDate.Date ? fromDate.Date : o.StartDate.Date, Delta: o.Quantity),
                         (Day: o.EndDate.Date.AddDays(1), Delta: -o.Quantity)
                     })
                     .OrderBy(c => c.Day)
                     .ThenBy(c => c.Delta))
        {
            running += change.Delta;
            peak = Math.Max(peak, running);
        }

        return peak;
    }

    public Task<int> ExpireStaleOrdersAsync()
    {
        var now = DateTime.UtcNow;
        return _context.RentalOrders
            .Where(order => order.OrderStatus == OrderStatuses.Pending
                         && order.ExpiresAt.HasValue
                         && order.ExpiresAt.Value <= now)
            .ExecuteUpdateAsync(setters => setters
                .SetProperty(order => order.OrderStatus, OrderStatuses.Expired));
    }

    public static string BuildContractText(Equipment equipment, User renter, int quantity, DateTime start, DateTime end, BookingQuote quote, string orderReference)
    {
        var text = new StringBuilder();
        text.AppendLine($"RENTAL AGREEMENT — {orderReference}");
        text.AppendLine();
        text.AppendLine($"Provider: {equipment.Company.CompanyName} ({equipment.Company.City})");
        text.AppendLine($"Renter: {renter.FullName} <{renter.Email}>, {renter.PhoneNumber}");
        text.AppendLine($"Equipment: {equipment.Name} (asset {equipment.SerialOrAssetCode}) × {quantity}");
        text.AppendLine($"Rental period: {start:yyyy-MM-dd} to {end:yyyy-MM-dd} ({quote.TotalDays} day(s))");
        text.AppendLine($"Daily rate: {equipment.DailyRate:N2} per unit");
        text.AppendLine($"Rental amount: {quote.RentalAmount:N2}");
        text.AppendLine($"Refundable security deposit: {quote.DepositAmount:N2}");
        text.AppendLine();
        text.AppendLine("PROVIDER TERMS AND CONDITIONS");
        text.AppendLine(equipment.Company.DefaultTermsAndConditions.Trim());

        if (!string.IsNullOrWhiteSpace(equipment.SpecificTerms))
        {
            text.AppendLine();
            text.AppendLine("EQUIPMENT-SPECIFIC TERMS");
            text.AppendLine(equipment.SpecificTerms.Trim());
        }

        return text.ToString();
    }

    /// <summary>
    /// Creates a pending RentalOrder with its accepted RentalAgreement. The availability check and
    /// insert run in one serializable transaction so two renters can't book the same last unit.
    /// </summary>
    public async Task<BookingResult> CreateBookingAsync(BookingReviewSnapshot review, string? deviceNote)
    {
        var start = review.StartDate.Date;
        var end = review.EndDate.Date;
        var validationError = ValidateRequest(start, end, review.Quantity, DateTime.Today);
        if (validationError is not null || review.TotalDays != CountDays(start, end))
        {
            return new BookingResult(null, validationError ?? "The booking review is invalid. Please review the request again.");
        }

        await using var transaction = await _context.Database.BeginTransactionAsync(IsolationLevel.Serializable);

        var equipment = await BookableEquipment()
            .Include(e => e.Company)
            .FirstOrDefaultAsync(e => e.EquipmentId == review.EquipmentId);
        if (equipment is null)
        {
            return new BookingResult(null, "This equipment is no longer available to book.");
        }

        var renter = await _context.Users.FirstOrDefaultAsync(u => u.UserId == review.RenterUserId && u.Role == "Renter");
        if (renter is null)
        {
            return new BookingResult(null, "Only renter accounts can book equipment.");
        }

        if (await _context.RentalOrders.AnyAsync(o => o.OrderReference == review.OrderReference))
        {
            return new BookingResult(null, "This booking review has already been used. Please review the request again.");
        }

        var unitsAvailable = await GetUnitsAvailableAsync(equipment, start, end);
        if (review.Quantity > unitsAvailable)
        {
            return new BookingResult(null, unitsAvailable == 0
                ? "No units are free for those dates. Try different dates."
                : $"Only {unitsAvailable} unit(s) are free for those dates.");
        }

        var now = DateTime.UtcNow;
        var order = new RentalOrder
        {
            OrderReference = review.OrderReference,
            RenterUserId = renter.UserId,
            CompanyId = equipment.CompanyId,
            EquipmentId = equipment.EquipmentId,
            Quantity = review.Quantity,
            StartDate = start,
            EndDate = end,
            TotalDays = review.TotalDays,
            TotalAmount = review.RentalAmount,
            OrderStatus = OrderStatuses.Pending,
            ExpiresAt = now.AddMinutes(30),
            CreatedAt = now,
            RentalAgreement = new RentalAgreement
            {
                ContractSnapshotText = review.ContractSnapshotText,
                RenterAccepted = true,
                AcceptedAt = DateTime.UtcNow,
                RenterIpOrDeviceNote = Truncate(deviceNote, 200)
            }
        };

        _context.RentalOrders.Add(order);
        await _context.SaveChangesAsync();
        await transaction.CommitAsync();

        return new BookingResult(order, null);
    }

    /// <summary>Renters may cancel their own orders while the provider hasn't acted on them yet.</summary>
    public async Task<bool> CancelPendingOrderAsync(int orderId, int renterUserId)
    {
        var order = await _context.RentalOrders
            .FirstOrDefaultAsync(o => o.OrderId == orderId && o.RenterUserId == renterUserId);

        if (order is null || order.OrderStatus != OrderStatuses.Pending)
        {
            return false;
        }

        if (order.ExpiresAt is { } expiresAt && expiresAt <= DateTime.UtcNow)
        {
            order.OrderStatus = OrderStatuses.Expired;
            await _context.SaveChangesAsync();
            return false;
        }

        order.OrderStatus = OrderStatuses.Cancelled;
        await _context.SaveChangesAsync();
        return true;
    }

    public async Task<string> GenerateOrderReferenceAsync()
    {
        while (true)
        {
            var suffix = new string(Enumerable.Range(0, 6)
                .Select(_ => ReferenceAlphabet[RandomNumberGenerator.GetInt32(ReferenceAlphabet.Length)])
                .ToArray());
            var reference = $"GG-{DateTime.UtcNow:yyMMdd}-{suffix}";

            if (!await _context.RentalOrders.AnyAsync(o => o.OrderReference == reference))
            {
                return reference;
            }
        }
    }

    private static string? Truncate(string? value, int maxLength) =>
        string.IsNullOrEmpty(value) || value.Length <= maxLength ? value : value[..maxLength];
}
