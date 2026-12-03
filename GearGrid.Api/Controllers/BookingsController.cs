using System.Linq.Expressions;
using System.Security.Cryptography;
using System.Text.Json;
using GearGrid.Data;
using GearGrid.DTOs.Bookings;
using GearGrid.DTOs.Common;
using GearGrid.Models;
using GearGrid.Services;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace GearGrid.Controllers;

[Route("api/[controller]")]
[Authorize(AuthenticationSchemes = JwtBearerDefaults.AuthenticationScheme, Roles = "Renter")]
[ProducesResponseType(typeof(ProblemDetails), StatusCodes.Status401Unauthorized)]
[ProducesResponseType(typeof(ProblemDetails), StatusCodes.Status403Forbidden)]
public sealed class BookingsController : ApiControllerBase
{
    private static readonly string[] OpenStatuses = { OrderStatuses.Pending, OrderStatuses.Approved, OrderStatuses.Active };
    private static readonly string[] PastStatuses = { OrderStatuses.Completed, OrderStatuses.Rejected, OrderStatuses.Cancelled, OrderStatuses.Expired };
    private static readonly string[] SpendStatuses = { OrderStatuses.Approved, OrderStatuses.Active, OrderStatuses.Completed };

    private readonly ApplicationDbContext _context;
    private readonly BookingService _booking;
    private readonly ITimeLimitedDataProtector _snapshotProtector;

    public BookingsController(
        ApplicationDbContext context,
        BookingService booking,
        IDataProtectionProvider dataProtectionProvider)
    {
        _context = context;
        _booking = booking;
        _snapshotProtector = dataProtectionProvider
            .CreateProtector("GearGrid.BookingReview.v1")
            .ToTimeLimitedDataProtector();
    }

    /// <summary>
    /// Prices a rental and returns the agreement text plus a signed <c>snapshotToken</c> (valid 30 minutes)
    /// to send to <c>POST /api/bookings</c>.
    /// </summary>
    [HttpPost("quote")]
    [ProducesResponseType(typeof(QuoteResponse), StatusCodes.Status200OK)]
    [ProducesResponseType(typeof(ValidationProblemDetails), StatusCodes.Status400BadRequest)]
    [ProducesResponseType(typeof(ProblemDetails), StatusCodes.Status404NotFound)]
    [ProducesResponseType(typeof(ProblemDetails), StatusCodes.Status409Conflict)]
    public async Task<ActionResult<QuoteResponse>> Quote(QuoteRequest request, CancellationToken cancellationToken)
    {
        var startDate = request.StartDate!.Value.Date;
        var endDate = request.EndDate!.Value.Date;
        var validationError = BookingService.ValidateRequest(startDate, endDate, request.Quantity, DateTime.Today);
        if (validationError is not null)
        {
            return BadRequestProblem(validationError);
        }

        var equipment = await _booking.BookableEquipment()
            .Include(item => item.Company)
            .FirstOrDefaultAsync(item => item.EquipmentId == request.EquipmentId, cancellationToken);
        if (equipment is null)
        {
            return NotFoundProblem("This equipment is not available to book.");
        }

        var availableQuantity = await _booking.GetUnitsAvailableAsync(equipment, startDate, endDate);
        if (request.Quantity > availableQuantity)
        {
            return ConflictProblem(availableQuantity == 0
                ? "No units are free for those dates. Try different dates."
                : $"Only {availableQuantity} unit(s) are free for those dates.");
        }

        var userId = CurrentUserId();
        var renter = await _context.Users
            .AsNoTracking()
            .FirstOrDefaultAsync(user => user.UserId == userId && user.Role == "Renter", cancellationToken);
        if (renter is null)
        {
            return Forbid();
        }

        var quote = BookingService.Quote(equipment, request.Quantity, startDate, endDate);
        var orderReference = await _booking.GenerateOrderReferenceAsync();
        var contractText = BookingService.BuildContractText(
            equipment,
            renter,
            request.Quantity,
            startDate,
            endDate,
            quote,
            orderReference);
        var snapshot = new BookingReviewSnapshot(
            equipment.EquipmentId,
            renter.UserId,
            request.Quantity,
            startDate,
            endDate,
            quote.TotalDays,
            equipment.DailyRate,
            equipment.SecurityDeposit,
            quote.RentalAmount,
            quote.DepositAmount,
            orderReference,
            contractText);
        var snapshotToken = _snapshotProtector.Protect(
            JsonSerializer.Serialize(snapshot),
            TimeSpan.FromMinutes(30));

        return Ok(new QuoteResponse
        {
            DailyRate = equipment.DailyRate,
            Days = quote.TotalDays,
            Subtotal = quote.RentalAmount,
            Deposit = quote.DepositAmount,
            Total = quote.TotalDue,
            AgreementText = contractText,
            SnapshotToken = snapshotToken
        });
    }

    /// <summary>Creates a Pending order from a quote snapshot. The hold expires after 30 minutes.</summary>
    [HttpPost]
    [ProducesResponseType(typeof(BookingOrderDto), StatusCodes.Status201Created)]
    [ProducesResponseType(typeof(ValidationProblemDetails), StatusCodes.Status400BadRequest)]
    [ProducesResponseType(typeof(ProblemDetails), StatusCodes.Status409Conflict)]
    public async Task<ActionResult<BookingOrderDto>> CreateBooking(
        CreateBookingRequest request,
        CancellationToken cancellationToken)
    {
        if (!request.AcceptTerms)
        {
            return FieldProblem("acceptTerms", "You must accept the rental agreement before booking.");
        }

        if (string.IsNullOrWhiteSpace(request.SnapshotToken))
        {
            return FieldProblem("snapshotToken", "A valid booking snapshot token is required.");
        }

        BookingReviewSnapshot? snapshot;
        try
        {
            var protectedJson = _snapshotProtector.Unprotect(request.SnapshotToken, out _);
            snapshot = JsonSerializer.Deserialize<BookingReviewSnapshot>(protectedJson);
        }
        catch (CryptographicException)
        {
            return BadRequestProblem("The booking review expired or is invalid. Request a new quote.");
        }
        catch (JsonException)
        {
            return BadRequestProblem("The booking review is invalid. Request a new quote.");
        }

        if (snapshot is null || snapshot.RenterUserId != CurrentUserId())
        {
            return BadRequestProblem("The booking review does not belong to the current renter.");
        }

        var result = await _booking.CreateBookingAsync(snapshot, DescribeDevice());
        if (!result.Succeeded)
        {
            return ConflictProblem(result.Error!);
        }

        var order = await _context.RentalOrders
            .AsNoTracking()
            .Where(rentalOrder => rentalOrder.OrderId == result.Order!.OrderId)
            .Select(ToDto)
            .FirstAsync(cancellationToken);

        return CreatedAtAction(nameof(GetById), new { id = order.OrderId }, order);
    }

    /// <summary>
    /// The current renter's orders, newest first. <c>status</c>: <c>open</c> (Pending, Approved, Active)
    /// or <c>past</c> (Completed, Rejected, Cancelled, Expired); omit for all.
    /// </summary>
    [HttpGet("my")]
    [ProducesResponseType(typeof(PagedResult<BookingOrderDto>), StatusCodes.Status200OK)]
    [ProducesResponseType(typeof(ValidationProblemDetails), StatusCodes.Status400BadRequest)]
    public async Task<ActionResult<PagedResult<BookingOrderDto>>> GetMine(
        [FromQuery] string? status,
        [FromQuery] int page = 1,
        [FromQuery] int pageSize = Paging.DefaultPageSize,
        CancellationToken cancellationToken = default)
    {
        if (!TryNormalizeFilter(status, new[] { "open", "past" }, out var filter))
        {
            return FieldProblem("status", "Status must be 'open' or 'past'.");
        }

        await _booking.ExpireStaleOrdersAsync();
        var query = MyOrders();
        if (filter == "open")
        {
            query = query.Where(order => OpenStatuses.Contains(order.OrderStatus));
        }
        else if (filter == "past")
        {
            query = query.Where(order => PastStatuses.Contains(order.OrderStatus));
        }

        return Ok(await query
            .OrderByDescending(order => order.CreatedAt)
            .ThenByDescending(order => order.OrderId)
            .Select(ToDto)
            .ToPagedResultAsync(new PageRequest(page, pageSize), cancellationToken));
    }

    /// <summary>Totals across all of the renter's orders, plus the next upcoming rental.</summary>
    [HttpGet("my/summary")]
    [ProducesResponseType(typeof(BookingSummaryDto), StatusCodes.Status200OK)]
    public async Task<ActionResult<BookingSummaryDto>> GetMySummary(CancellationToken cancellationToken)
    {
        await _booking.ExpireStaleOrdersAsync();
        var counts = await MyOrders()
            .GroupBy(order => order.OrderStatus)
            .Select(group => new { Status = group.Key, Count = group.Count(), Amount = group.Sum(order => order.TotalAmount) })
            .ToListAsync(cancellationToken);

        var today = DateTime.Today;
        var nextUp = await MyOrders()
            .Where(order => order.OrderStatus == OrderStatuses.Active
                         || (order.OrderStatus == OrderStatuses.Approved && order.EndDate >= today))
            .OrderBy(order => order.OrderStatus == OrderStatuses.Active ? 0 : 1)
            .ThenBy(order => order.StartDate)
            .Select(ToDto)
            .FirstOrDefaultAsync(cancellationToken);

        return Ok(new BookingSummaryDto
        {
            AwaitingProvider = counts.Where(row => row.Status == OrderStatuses.Pending).Sum(row => row.Count),
            UpcomingAndActive = counts
                .Where(row => row.Status == OrderStatuses.Approved || row.Status == OrderStatuses.Active)
                .Sum(row => row.Count),
            TotalBookings = counts.Sum(row => row.Count),
            ConfirmedSpend = counts.Where(row => SpendStatuses.Contains(row.Status)).Sum(row => row.Amount),
            NextUp = nextUp
        });
    }

    [HttpGet("{id:int}")]
    [ProducesResponseType(typeof(BookingOrderDto), StatusCodes.Status200OK)]
    [ProducesResponseType(typeof(ProblemDetails), StatusCodes.Status404NotFound)]
    public async Task<ActionResult<BookingOrderDto>> GetById(int id, CancellationToken cancellationToken)
    {
        await _booking.ExpireStaleOrdersAsync();
        var order = await MyOrders()
            .Where(rentalOrder => rentalOrder.OrderId == id)
            .Select(ToDto)
            .FirstOrDefaultAsync(cancellationToken);

        return order is null ? NotFoundProblem("Booking not found.") : Ok(order);
    }

    /// <summary>Cancels a Pending order. Approved and later orders can't be cancelled here.</summary>
    [HttpPost("{id:int}/cancel")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType(typeof(ProblemDetails), StatusCodes.Status404NotFound)]
    [ProducesResponseType(typeof(ProblemDetails), StatusCodes.Status409Conflict)]
    public async Task<IActionResult> Cancel(int id, CancellationToken cancellationToken)
    {
        var userId = CurrentUserId();
        var orderExists = await _context.RentalOrders
            .AnyAsync(order => order.OrderId == id && order.RenterUserId == userId, cancellationToken);
        if (!orderExists)
        {
            return NotFoundProblem("Booking not found.");
        }

        if (!await _booking.CancelPendingOrderAsync(id, userId))
        {
            return ConflictProblem("That booking is no longer pending and cannot be cancelled.");
        }

        return NoContent();
    }

    private IQueryable<RentalOrder> MyOrders()
    {
        var userId = CurrentUserId();
        return _context.RentalOrders.AsNoTracking().Where(order => order.RenterUserId == userId);
    }

    private string DescribeDevice()
    {
        var ip = HttpContext.Connection.RemoteIpAddress?.ToString() ?? "unknown IP";
        var agent = Request.Headers.UserAgent.ToString();
        return string.IsNullOrWhiteSpace(agent) ? ip : $"{ip} | {agent}";
    }

    private static readonly Expression<Func<RentalOrder, BookingOrderDto>> ToDto = order => new BookingOrderDto
    {
        OrderId = order.OrderId,
        OrderReference = order.OrderReference,
        EquipmentId = order.EquipmentId,
        EquipmentName = order.Equipment.Name,
        EquipmentImageUrl = order.Equipment.ImageUrl,
        CategoryName = order.Equipment.Category.CategoryName,
        CompanyName = order.Company.CompanyName,
        CompanyCity = order.Company.City,
        CompanyPhysicalAddress = order.Company.PhysicalAddress,
        CompanyPhone = order.Company.BusinessPhone,
        CompanyEmail = order.Company.BusinessEmail,
        Quantity = order.Quantity,
        StartDate = order.StartDate,
        EndDate = order.EndDate,
        TotalDays = order.TotalDays,
        TotalAmount = order.TotalAmount,
        Status = order.OrderStatus,
        ExpiresAt = order.ExpiresAt,
        ProviderNotes = order.ProviderNotes,
        CreatedAt = order.CreatedAt,
        AgreementText = order.RentalAgreement == null ? null : order.RentalAgreement.ContractSnapshotText,
        RenterAccepted = order.RentalAgreement == null ? null : (bool?)order.RentalAgreement.RenterAccepted,
        AcceptedAt = order.RentalAgreement == null ? null : (DateTime?)order.RentalAgreement.AcceptedAt
    };
}
