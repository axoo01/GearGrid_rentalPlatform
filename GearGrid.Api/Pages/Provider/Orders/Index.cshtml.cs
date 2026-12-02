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
public class IndexModel : PageModel
{
    public static readonly string[] HistoryStatuses =
    {
        OrderStatuses.Approved,
        OrderStatuses.Active,
        OrderStatuses.Completed,
        OrderStatuses.Rejected,
        OrderStatuses.Expired,
        OrderStatuses.Cancelled
    };

    private readonly ApplicationDbContext _context;
    private readonly BookingService _booking;

    public IndexModel(ApplicationDbContext context, BookingService booking)
    {
        _context = context;
        _booking = booking;
    }

    [BindProperty(SupportsGet = true)]
    public string Tab { get; set; } = "incoming";

    public IReadOnlyList<RentalOrder> Items { get; private set; } = Array.Empty<RentalOrder>();
    public int PendingCount { get; private set; }
    public int HistoryCount { get; private set; }

    [TempData]
    public string? Message { get; set; }

    public async Task<IActionResult> OnGetAsync()
    {
        await _booking.ExpireStaleOrdersAsync();
        var userId = int.Parse(User.FindFirstValue(ClaimTypes.NameIdentifier)!);

        var company = await _context.Companies
            .AsNoTracking()
            .FirstOrDefaultAsync(c => c.OwnerUserId == userId);

        if (company is null)
        {
            return RedirectToPage("/Provider/CompanySetup");
        }

        if (company.VerificationStatus != "Approved")
        {
            return RedirectToPage("/Provider/Index");
        }

        var companyOrders = _context.RentalOrders
            .AsNoTracking()
            .Where(o => o.CompanyId == company.CompanyId);

        PendingCount = await companyOrders.CountAsync(o => o.OrderStatus == OrderStatuses.Pending);
        HistoryCount = await companyOrders.CountAsync(o => HistoryStatuses.Contains(o.OrderStatus));

        if (Tab == "history")
        {
            companyOrders = companyOrders.Where(o => HistoryStatuses.Contains(o.OrderStatus));
        }
        else
        {
            Tab = "incoming";
            companyOrders = companyOrders.Where(o => o.OrderStatus == OrderStatuses.Pending);
        }

        Items = await companyOrders
            .Include(o => o.Renter)
            .Include(o => o.Equipment)
            .OrderByDescending(o => o.CreatedAt)
            .ToListAsync();

        return Page();
    }
}
