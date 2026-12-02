using System.Data;
using System.Security.Claims;
using GearGrid.Data;
using GearGrid.Models;
using GearGrid.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.RazorPages;
using Microsoft.EntityFrameworkCore;

namespace GearGrid.Pages.Provider.OrderPages;

[Authorize(Roles = "Provider")]
public class DetailsModel : PageModel
{
    private readonly ApplicationDbContext _context;
    private readonly BookingService _booking;

    public DetailsModel(ApplicationDbContext context, BookingService booking)
    {
        _context = context;
        _booking = booking;
    }

    public RentalOrder Order { get; private set; } = null!;
    public int AvailableUnitsForDates { get; private set; }

    // Pickup instructions (approve) or the reason (decline)
    [BindProperty]
    public string? Notes { get; set; }

    [TempData]
    public string? Message { get; set; }

    public async Task<IActionResult> OnGetAsync(int id)
    {
        await _booking.ExpireStaleOrdersAsync();
        var order = await FindOwnedOrderAsync(id);
        if (order is null)
        {
            return NotFound();
        }

        Order = order;
        AvailableUnitsForDates = await _booking.GetUnitsAvailableAsync(order.Equipment, order.StartDate, order.EndDate, order.OrderId);
        return Page();
    }

    public async Task<IActionResult> OnPostApproveAsync(int id)
    {
        if (Notes?.Length > 1000)
        {
            return Back(id, "The note is too long (1000 characters maximum).");
        }

        await using var transaction = await _context.Database.BeginTransactionAsync(IsolationLevel.Serializable);
        var order = await FindOwnedOrderAsync(id);
        if (order is null)
        {
            return NotFound();
        }

        if (order.OrderStatus != OrderStatuses.Pending)
        {
            return Back(id, "Only pending orders can be approved.");
        }

        if (IsExpired(order))
        {
            order.OrderStatus = OrderStatuses.Expired;
            await _context.SaveChangesAsync();
            await transaction.CommitAsync();
            return Back(id, "This booking hold expired after 30 minutes and has been released. It can no longer be approved.");
        }

        if (order.Equipment.Status == "Maintenance")
        {
            return Back(id, "This equipment is in maintenance, so the order can't be approved.");
        }

        var availableUnits = await _booking.GetUnitsAvailableAsync(
            order.Equipment, order.StartDate, order.EndDate, order.OrderId);
        if (order.Quantity > availableUnits)
        {
            return Back(id, $"Only {availableUnits} unit(s) are available for those dates, but this order needs {order.Quantity}.");
        }

        order.OrderStatus = OrderStatuses.Approved;
        order.ProviderNotes = string.IsNullOrWhiteSpace(Notes) ? null : Notes.Trim();

        await _context.SaveChangesAsync();
        await transaction.CommitAsync();
        return Back(id, $"Order {order.OrderReference} approved. Availability is calculated for the rental dates.");
    }

    public async Task<IActionResult> OnPostDeclineAsync(int id)
    {
        if (string.IsNullOrWhiteSpace(Notes))
        {
            return Back(id, "Please give a reason for declining the order.");
        }

        if (Notes.Length > 1000)
        {
            return Back(id, "The reason is too long (1000 characters maximum).");
        }

        await using var transaction = await _context.Database.BeginTransactionAsync(IsolationLevel.Serializable);
        var order = await FindOwnedOrderAsync(id);
        if (order is null)
        {
            return NotFound();
        }

        if (order.OrderStatus != OrderStatuses.Pending)
        {
            return Back(id, "Only pending orders can be declined.");
        }

        if (IsExpired(order))
        {
            order.OrderStatus = OrderStatuses.Expired;
            await _context.SaveChangesAsync();
            await transaction.CommitAsync();
            return Back(id, "This booking hold expired after 30 minutes and has been released. It can no longer be declined.");
        }

        order.OrderStatus = OrderStatuses.Rejected;
        order.ProviderNotes = Notes.Trim();

        await _context.SaveChangesAsync();
        await transaction.CommitAsync();
        return Back(id, $"Order {order.OrderReference} declined.");
    }

    // Approved -> Active: the renter picked the equipment up
    public async Task<IActionResult> OnPostActivateAsync(int id)
    {
        var order = await FindOwnedOrderAsync(id);
        if (order is null)
        {
            return NotFound();
        }

        if (order.OrderStatus != "Approved")
        {
            return Back(id, "Only approved orders can be marked as active.");
        }

        order.OrderStatus = "Active";

        await _context.SaveChangesAsync();
        return Back(id, $"Order {order.OrderReference} is now active.");
    }

    // Active -> Completed: the rental is closed and availability follows the date-range calculation.
    public async Task<IActionResult> OnPostCompleteAsync(int id)
    {
        var order = await FindOwnedOrderAsync(id);
        if (order is null)
        {
            return NotFound();
        }

        if (order.OrderStatus != "Active")
        {
            return Back(id, "Only active orders can be marked as completed.");
        }

        order.OrderStatus = OrderStatuses.Completed;

        await _context.SaveChangesAsync();
        return Back(id, $"Order {order.OrderReference} completed.");
    }

    private static bool IsExpired(RentalOrder order) =>
        order.ExpiresAt.HasValue && order.ExpiresAt.Value <= DateTime.UtcNow;

    private IActionResult Back(int id, string message)
    {
        Message = message;
        return RedirectToPage("/Provider/Orders/Details", new { id });
    }

    // Ownership check in ONE place: the order must belong to this provider's approved company.
    // The id from the URL is never trusted on its own.
    private async Task<RentalOrder?> FindOwnedOrderAsync(int id)
    {
        var userId = int.Parse(User.FindFirstValue(ClaimTypes.NameIdentifier)!);

        return await _context.RentalOrders
            .Include(o => o.Renter)
            .Include(o => o.Equipment)
            .Include(o => o.RentalAgreement)
            .FirstOrDefaultAsync(o => o.OrderId == id
                                   && o.Company.OwnerUserId == userId
                                   && o.Company.VerificationStatus == "Approved");
    }
}
