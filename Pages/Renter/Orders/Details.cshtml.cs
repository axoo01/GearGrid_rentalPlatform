using System.Security.Claims;
using GearGrid.Data;
using GearGrid.Models;
using GearGrid.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.RazorPages;
using Microsoft.EntityFrameworkCore;

namespace GearGrid.Pages.Renter.Orders;

[Authorize(Roles = "Renter")]
public class DetailsModel : PageModel
{
    private readonly ApplicationDbContext _context;
    private readonly BookingService _booking;

    public DetailsModel(ApplicationDbContext context, BookingService booking)
    {
        _context = context;
        _booking = booking;
    }

    [TempData]
    public string? Message { get; set; }

    public RentalOrder Order { get; private set; } = null!;

    public async Task<IActionResult> OnGetAsync(int id)
    {
        await _booking.ExpireStaleOrdersAsync();

        // Scoped to the signed-in renter: someone else's order id is a 404, not a leak.
        var order = await _context.RentalOrders
            .AsNoTracking()
            .Include(o => o.Equipment).ThenInclude(e => e.Category)
            .Include(o => o.Company)
            .Include(o => o.RentalAgreement)
            .FirstOrDefaultAsync(o => o.OrderId == id && o.RenterUserId == CurrentUserId());

        if (order is null)
        {
            return NotFound();
        }

        Order = order;
        return Page();
    }

    public async Task<IActionResult> OnPostCancelAsync(int id)
    {
        Message = await _booking.CancelPendingOrderAsync(id, CurrentUserId())
            ? "Your booking request was cancelled."
            : "That booking can no longer be cancelled.";

        return RedirectToPage(new { id });
    }

    private int CurrentUserId() => int.Parse(User.FindFirstValue(ClaimTypes.NameIdentifier)!);
}
