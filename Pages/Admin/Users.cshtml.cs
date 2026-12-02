using System.Security.Claims;
using GearGrid.Data;
using GearGrid.Models;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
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
                .AsNoTracking()
                .OrderBy(u => u.FullName)
                .ToListAsync();

            Companies = await _context.Companies
                .AsNoTracking()
                .Include(c => c.Owner)
                .OrderBy(c => c.CompanyName)
                .ToListAsync();
        }

        public Task<IActionResult> OnPostApproveCompanyAsync(int companyId) =>
            SetCompanyVerificationAsync(companyId, "Approved");

        public Task<IActionResult> OnPostRejectCompanyAsync(int companyId) =>
            SetCompanyVerificationAsync(companyId, "Rejected");

        private async Task<IActionResult> SetCompanyVerificationAsync(int companyId, string status)
        {
            var company = await _context.Companies.FindAsync(companyId);
            if (company is null)
            {
                return NotFound();
            }

            if (company.VerificationStatus != "Pending")
            {
                TempData["Message"] = $"'{company.CompanyName}' is no longer pending review.";
                return RedirectToPage();
            }

            company.VerificationStatus = status;
            company.VerifiedAt = status == "Approved" ? DateTime.UtcNow : null;
            company.VerifiedByAdminId = int.Parse(User.FindFirstValue(ClaimTypes.NameIdentifier)!);
            await _context.SaveChangesAsync();

            TempData["Message"] = $"Company '{company.CompanyName}' was {status.ToLowerInvariant()}.";
            return RedirectToPage();
        }
    }
}
