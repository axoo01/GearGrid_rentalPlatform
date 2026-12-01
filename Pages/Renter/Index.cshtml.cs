using System.Security.Claims;
using GearGrid.Data;
using GearGrid.Models;
using GearGrid.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.RazorPages;
using Microsoft.EntityFrameworkCore;

namespace GearGrid.Pages.Renter;

[Authorize(Roles = "Renter")]
public class IndexModel : PageModel
{
    private readonly ApplicationDbContext _context;
    private readonly BookingService _booking;

    public IndexModel(ApplicationDbContext context, BookingService booking)
    {
        _context = context;
        _booking = booking;
    }

    /// <summary>"all", "open" (pending/approved/active) or "past" (completed/rejected/cancelled/expired).</summary>
    [BindProperty(SupportsGet = true)]
    public string Tab { get; set; } = "all";

    [TempData]
    public string? Message { get; set; }

    public IReadOnlyList<RentalOrder> Orders { get; private set; } = Array.Empty<RentalOrder>();

    public int PendingCount { get; private set; }
    public int UpcomingCount { get; private set; }
    public int TotalCount { get; private set; }
    public decimal TotalSpent { get; private set; }
    public RentalOrder? NextRental { get; private set; }

    public async Task OnGetAsync()
    {
        await _booking.ExpireStaleOrdersAsync();
        var mine = _context.RentalOrders.AsNoTracking().Where(o => o.RenterUserId == CurrentUserId());
        var today = DateTime.Today;

        TotalCount = await mine.CountAsync();
        PendingCount = await mine.CountAsync(o => o.OrderStatus == OrderStatuses.Pending);
        UpcomingCount = await mine.CountAsync(o => (o.OrderStatus == OrderStatuses.Approved || o.OrderStatus == OrderStatuses.Active)
                                                && o.EndDate >= today);
        TotalSpent = await mine
            .Where(o => o.OrderStatus == OrderStatuses.Approved || o.OrderStatus == OrderStatuses.Active || o.OrderStatus == OrderStatuses.Completed)
            .SumAsync(o => (decimal?)o.TotalAmount) ?? 0m;

        NextRental = await mine
            .Include(o => o.Equipment)
            .Include(o => o.Company)
            .Where(o => (o.OrderStatus == OrderStatuses.Approved || o.OrderStatus == OrderStatuses.Active) && o.EndDate >= today)
            .OrderBy(o => o.StartDate)
            .FirstOrDefaultAsync();

        var filtered = Tab switch
        {
            "open" => mine.Where(o => OrderStatuses.Reserving.Contains(o.OrderStatus)),
            "past" => mine.Where(o => !OrderStatuses.Reserving.Contains(o.OrderStatus)),
            _ => mine
        };

        Orders = await filtered
            .Include(o => o.Equipment)
            .Include(o => o.Company)
            .OrderByDescending(o => o.CreatedAt)
            .ToListAsync();
    }

    public async Task<IActionResult> OnPostCancelAsync(int id)
    {
        Message = await _booking.CancelPendingOrderAsync(id, CurrentUserId())
            ? "Your booking request was cancelled."
            : "That booking can no longer be cancelled.";

        return RedirectToPage(new { Tab });
    }

    private int CurrentUserId() => int.Parse(User.FindFirstValue(ClaimTypes.NameIdentifier)!);
}
