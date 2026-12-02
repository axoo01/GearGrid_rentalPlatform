
using GearGrid.Data;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc.RazorPages;
using Microsoft.EntityFrameworkCore;

namespace GearGrid.Pages.Admin
{
    [Authorize(Roles = "Admin")]
    public class IndexModel : PageModel
    {
        private readonly ApplicationDbContext _context;

        public IndexModel(ApplicationDbContext context)
        {
            _context = context;
        }

        public int UserCount { get; set; }
        public int CompanyCount { get; set; }
        public int EquipmentCount { get; set; }
        public int OrderCount { get; set; }

        public async Task OnGetAsync()
        {
            UserCount = await _context.Users.CountAsync();
            CompanyCount = await _context.Companies.CountAsync();
            EquipmentCount = await _context.Equipment.CountAsync();
            OrderCount = await _context.RentalOrders.CountAsync();
        }
    }
}
