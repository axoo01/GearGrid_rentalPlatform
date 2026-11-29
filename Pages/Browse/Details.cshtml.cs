using GearGrid.Models;
using GearGrid.Services;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.RazorPages;
using Microsoft.EntityFrameworkCore;

namespace GearGrid.Pages.Browse;

public class DetailsModel : PageModel
{
    private readonly BookingService _booking;

    public DetailsModel(BookingService booking)
    {
        _booking = booking;
    }

    public Equipment Item { get; private set; } = null!;

    public IReadOnlyList<Equipment> MoreFromProvider { get; private set; } = Array.Empty<Equipment>();

    public bool IsRenter => User.IsInRole("Renter");

    public bool IsSignedIn => User.Identity?.IsAuthenticated == true;

    public async Task<IActionResult> OnGetAsync(int id)
    {
        var item = await _booking.BookableEquipment()
            .AsNoTracking()
            .Include(e => e.Category)
            .Include(e => e.Company)
            .FirstOrDefaultAsync(e => e.EquipmentId == id);

        if (item is null)
        {
            return NotFound();
        }

        Item = item;

        MoreFromProvider = await _booking.BookableEquipment()
            .AsNoTracking()
            .Include(e => e.Category)
            .Where(e => e.CompanyId == item.CompanyId && e.EquipmentId != item.EquipmentId)
            .OrderByDescending(e => e.EquipmentId)
            .Take(3)
            .ToListAsync();

        return Page();
    }
}
