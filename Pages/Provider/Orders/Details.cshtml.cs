using System.Security.Claims;
using GearGrid.Data;
using GearGrid.Models;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.RazorPages;
using Microsoft.EntityFrameworkCore;

namespace GearGrid.Pages.Provider.OrderPages;

[Authorize(Roles = "Provider")]
public class DetailsModel : PageModel
{
    private readonly ApplicationDbContext _context;

    public DetailsModel(ApplicationDbContext context)
    {
        _context = context;
    }

    public RentalOrder Order { get; private set; } = null!;

    // Pickup instructions (approve) or the reason (decline)
    [BindProperty]
    public string? Notes { get; set; }

    [TempData]
    public string? Message { get; set; }

    public async Task<IActionResult> OnGetAsync(int id)
    {
        var order = await FindOwnedOrderAsync(id);
        if (order is null)
        {
            return NotFound();
        }

        Order = order;
        return Page();
    }

    // Pending -> Approved: reserves the stock
    public async Task<IActionResult> OnPostApproveAsync(int id)
    {
        var order = await FindOwnedOrderAsync(id);
        if (order is null)
        {
            return NotFound();
        }

        if (order.OrderStatus != "Pending")
        {
            return Back(id, "Only pending orders can be approved.");
        }

        var item = order.Equipment;

        if (item.Status == "Maintenance")
        {
            return Back(id, "This equipment is in maintenance, so the order can't be approved.");
        }

        if (order.Quantity > item.AvailableQuantity)
        {
            return Back(id, $"Only {item.AvailableQuantity} unit(s) are in stock, but this order needs {order.Quantity}.");
        }

        if (Notes?.Length > 1000)
        {
            return Back(id, "The note is too long (1000 characters maximum).");
        }

        item.AvailableQuantity -= order.Quantity;
        if (item.AvailableQuantity == 0)
        {
            item.Status = "Rented";
        }

        order.OrderStatus = "Approved";
        order.ProviderNotes = string.IsNullOrWhiteSpace(Notes) ? null : Notes.Trim();

        await _context.SaveChangesAsync();
        return Back(id, $"Order {order.OrderReference} approved. {order.Quantity} unit(s) reserved.");
    }

    // Pending -> Rejected: a reason is required
    public async Task<IActionResult> OnPostDeclineAsync(int id)
    {
        var order = await FindOwnedOrderAsync(id);
        if (order is null)
        {
            return NotFound();
        }

        if (order.OrderStatus != "Pending")
        {
            return Back(id, "Only pending orders can be declined.");
        }

        if (string.IsNullOrWhiteSpace(Notes))
        {
            return Back(id, "Please give a reason for declining the order.");
        }

        if (Notes.Length > 1000)
        {
            return Back(id, "The reason is too long (1000 characters maximum).");
        }

        order.OrderStatus = "Rejected";
        order.ProviderNotes = Notes.Trim();

        await _context.SaveChangesAsync();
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

    // Active -> Completed: the equipment came back, so the stock is restored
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

        var item = order.Equipment;
        item.AvailableQuantity = Math.Min(item.TotalQuantity, item.AvailableQuantity + order.Quantity);
        if (item.Status == "Rented" && item.AvailableQuantity > 0)
        {
            item.Status = "Available";
        }

        order.OrderStatus = "Completed";

        await _context.SaveChangesAsync();
        return Back(id, $"Order {order.OrderReference} completed. {order.Quantity} unit(s) back in stock.");
    }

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
