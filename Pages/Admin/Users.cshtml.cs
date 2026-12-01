
using GearGrid.Data;
using GearGrid.Models;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc.RazorPages;
using Microsoft.EntityFrameworkCore;

namespace GearGrid.Pages.Admin
{
    [Authorize(Roles = "Admin")]
    public class UsersModel : PageModel
    {
        private readonly ApplicationDbContext _context;

        public UsersModel(ApplicationDbContext context)
        {
            _context = context;
        }

        public List<User> Users { get; set; } = new();
        public List<Company> Companies { get; set; } = new();

        public async Task OnGetAsync()
        {
            Users = await _context.Users
                .OrderBy(u => u.FullName)
                .ToListAsync();

            Companies = await _context.Companies
                .Include(c => c.Owner)
                .OrderBy(c => c.CompanyName)
                .ToListAsync();
        }
    }
}
