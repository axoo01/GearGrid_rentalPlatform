using System.Security.Claims;
using GearGrid.Data;
using GearGrid.Models;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.RazorPages;
using Microsoft.EntityFrameworkCore;

namespace GearGrid.Pages.Provider.OrderPages;

[Authorize(Roles = "Provider")]
public class IndexModel : PageModel
{
    public static readonly string[] AllStatuses =
        { "Pending", "Approved", "Active", "Completed", "Rejected", "Cancelled" };

    private readonly ApplicationDbContext _context;

    public IndexModel(ApplicationDbContext context)
    {
        _context = context;
    }

    [BindProperty(SupportsGet = true)]
    public string? Status { get; set; }

    public IReadOnlyList<RentalOrder> Items { get; private set; } = Array.Empty<RentalOrder>();
    public Dictionary<string, int> Counts { get; private set; } = new();

    [TempData]
    public string? Message { get; set; }

    public async Task<IActionResult> OnGetAsync()
    {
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

        // Only orders for THIS company
        var query = _context.RentalOrders
            .AsNoTracking()
            .Where(o => o.CompanyId == company.CompanyId);

        Counts = await query
            .GroupBy(o => o.OrderStatus)
            .Select(g => new { Status = g.Key, Count = g.Count() })
            .ToDictionaryAsync(x => x.Status, x => x.Count);

        if (!string.IsNullOrEmpty(Status) && AllStatuses.Contains(Status))
        {
            query = query.Where(o => o.OrderStatus == Status);
        }
        else
        {
            Status = null;
        }

        // Pending orders first, then newest
        Items = await query
            .Include(o => o.Renter)
            .Include(o => o.Equipment)
            .OrderBy(o => o.OrderStatus == "Pending" ? 0 : 1)
            .ThenByDescending(o => o.CreatedAt)
            .ToListAsync();

        return Page();
    }
}
