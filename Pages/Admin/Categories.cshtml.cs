using System.ComponentModel.DataAnnotations;
using GearGrid.Data;
using GearGrid.Models;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.RazorPages;
using Microsoft.EntityFrameworkCore;

namespace GearGrid.Pages.Admin
{
    [Authorize(Roles = "Admin")]
    public class CategoriesModel : PageModel
    {
        private readonly ApplicationDbContext _context;

        public CategoriesModel(ApplicationDbContext context)
        {
            _context = context;
        }

        [BindProperty]
        public CategoryInput Input { get; set; } = new();

        [TempData]
        public string? Message { get; set; }

        [TempData]
        public bool MessageIsError { get; set; }

        public IReadOnlyList<Category> Categories { get; private set; } = Array.Empty<Category>();

        public async Task OnGetAsync()
        {
            await LoadCategoriesAsync();
        }

        public async Task<IActionResult> OnPostCreateAsync()
        {
            if (!ModelState.IsValid)
            {
                await LoadCategoriesAsync();
                return Page();
            }

            var name = Input.CategoryName.Trim();
            if (await CategoryNameExistsAsync(name))
            {
                ModelState.AddModelError("Input.CategoryName", "A category with this name already exists.");
                await LoadCategoriesAsync();
                return Page();
            }

            _context.Categories.Add(new Category
            {
                CategoryName = name,
                Description = NormalizeDescription(Input.Description)
            });
            await _context.SaveChangesAsync();

            Message = $"Category '{name}' was created.";
            MessageIsError = false;
            return RedirectToPage();
        }

        public async Task<IActionResult> OnPostEditAsync()
        {
            if (Input.CategoryId <= 0)
            {
                return NotFound();
            }

            if (!ModelState.IsValid)
            {
                await LoadCategoriesAsync();
                return Page();
            }

            var category = await _context.Categories.FindAsync(Input.CategoryId);
            if (category is null)
            {
                return NotFound();
            }

            var name = Input.CategoryName.Trim();
            if (await CategoryNameExistsAsync(name, category.CategoryId))
            {
                ModelState.AddModelError("Input.CategoryName", "A category with this name already exists.");
                await LoadCategoriesAsync();
                return Page();
            }

            category.CategoryName = name;
            category.Description = NormalizeDescription(Input.Description);
            await _context.SaveChangesAsync();

            Message = $"Category '{name}' was updated.";
            MessageIsError = false;
            return RedirectToPage();
        }

        public async Task<IActionResult> OnPostDeleteAsync(int categoryId)
        {
            var category = await _context.Categories.FindAsync(categoryId);
            if (category is null)
            {
                return NotFound();
            }

            _context.Categories.Remove(category);
            try
            {
                await _context.SaveChangesAsync();
                Message = $"Category '{category.CategoryName}' was deleted.";
                MessageIsError = false;
            }
            catch (DbUpdateException)
            {
                Message = "This category can't be deleted because equipment is assigned to it.";
                MessageIsError = true;
            }

            return RedirectToPage();
        }

        private async Task LoadCategoriesAsync()
        {
            Categories = await _context.Categories
                .AsNoTracking()
                .Include(category => category.EquipmentItems)
                .OrderBy(category => category.CategoryName)
                .ToListAsync();
        }

        private Task<bool> CategoryNameExistsAsync(string name, int excludingCategoryId = 0) =>
            _context.Categories.AnyAsync(category => category.CategoryId != excludingCategoryId
                                                   && category.CategoryName == name);

        private static string? NormalizeDescription(string? description) =>
            string.IsNullOrWhiteSpace(description) ? null : description.Trim();

        public sealed class CategoryInput
        {
            public int CategoryId { get; set; }

            [Required, MaxLength(100)]
            public string CategoryName { get; set; } = string.Empty;

            [MaxLength(500)]
            public string? Description { get; set; }
        }
    }
}
