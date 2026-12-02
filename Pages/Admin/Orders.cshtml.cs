
using GearGrid.Data;
using GearGrid.Models;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc.RazorPages;
using Microsoft.EntityFrameworkCore;

namespace GearGrid.Pages.Admin
{
    [Authorize(Roles = "Admin")]
    public class OrdersModel : PageModel
    {
        private readonly ApplicationDbContext _context;

        public OrdersModel(ApplicationDbContext context)
        {
            _context = context;
        }

        public List<RentalOrder> Orders { get; set; } = new();

        public async Task OnGetAsync()
        {
            Orders = await _context.RentalOrders
                .Include(o => o.Equipment)
                .Include(o => o.Renter)
                .Include(o => o.Company)
                .OrderByDescending(o => o.CreatedAt)
                .ToListAsync();
        }
    }
}
