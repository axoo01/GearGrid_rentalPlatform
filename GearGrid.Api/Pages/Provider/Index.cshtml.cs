using System.Security.Claims;
using GearGrid.Data;
using GearGrid.Models;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.RazorPages;
using Microsoft.EntityFrameworkCore;

namespace GearGrid.Pages.Provider;

[Authorize(Roles = "Provider")]
public class IndexModel : PageModel
{
    private readonly ApplicationDbContext _context;

    public IndexModel(ApplicationDbContext context)
    {
        _context = context;
    }

    public Company Company { get; private set; } = null!;

    // Stock summary shown on the dashboard
    public int ItemCount { get; private set; }
    public int UnitsInStock { get; private set; }
    public int TotalUnits { get; private set; }
    public int PendingOrders { get; private set; }

    public async Task<IActionResult> OnGetAsync()
    {
        var userId = int.Parse(User.FindFirstValue(ClaimTypes.NameIdentifier)!);

        var company = await _context.Companies
            .AsNoTracking()
            .FirstOrDefaultAsync(c => c.OwnerUserId == userId);

        // No company yet: send the provider to the setup form
        if (company is null)
        {
            return RedirectToPage("/Provider/CompanySetup");
        }

        Company = company;

        if (company.VerificationStatus == "Approved")
        {
            // Everything is filtered by THIS company's id
            var stock = _context.Equipment
                .AsNoTracking()
                .Where(e => e.CompanyId == company.CompanyId);

            ItemCount = await stock.CountAsync();
            UnitsInStock = await stock.SumAsync(e => e.AvailableQuantity);
            TotalUnits = await stock.SumAsync(e => e.TotalQuantity);

            PendingOrders = await _context.RentalOrders
                .CountAsync(o => o.CompanyId == company.CompanyId && o.OrderStatus == "Pending");
        }

        return Page();
    }
}
