using GearGrid.Data;
using GearGrid.Models;
using GearGrid.Services;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.RazorPages;
using Microsoft.EntityFrameworkCore;

namespace GearGrid.Pages.Browse;

public class IndexModel : PageModel
{
    public const int PageSize = 12;

    private readonly ApplicationDbContext _context;
    private readonly BookingService _booking;

    public IndexModel(ApplicationDbContext context, BookingService booking)
    {
        _context = context;
        _booking = booking;
    }

    [BindProperty(SupportsGet = true)]
    public string? SearchTerm { get; set; }

    [BindProperty(SupportsGet = true)]
    public int? CategoryId { get; set; }

    [BindProperty(SupportsGet = true)]
    public string? City { get; set; }

    [BindProperty(SupportsGet = true)]
    public decimal? MinRate { get; set; }

    [BindProperty(SupportsGet = true)]
    public decimal? MaxRate { get; set; }

    [BindProperty(SupportsGet = true)]
    public bool InStockOnly { get; set; } = true;

    [BindProperty(SupportsGet = true)]
    public string Sort { get; set; } = "newest";

    [BindProperty(SupportsGet = true, Name = "p")]
    public int CurrentPage { get; set; } = 1;

    public IReadOnlyList<Category> Categories { get; private set; } = Array.Empty<Category>();
    public IReadOnlyList<string> Cities { get; private set; } = Array.Empty<string>();
    public IReadOnlyList<Equipment> Results { get; private set; } = Array.Empty<Equipment>();
    public int TotalResults { get; private set; }
    public int TotalPages { get; private set; }

    public bool HasFilters =>
        !string.IsNullOrWhiteSpace(SearchTerm) || CategoryId.HasValue || !string.IsNullOrWhiteSpace(City)
        || MinRate.HasValue || MaxRate.HasValue || !InStockOnly;

    public async Task OnGetAsync()
    {
        // An unchecked checkbox sends nothing, so "in stock" is only off when the form says so.
        if (Request.Query.ContainsKey("searched") && !Request.Query.ContainsKey(nameof(InStockOnly)))
        {
            InStockOnly = false;
        }

        Categories = await _context.Categories
            .AsNoTracking()
            .OrderBy(c => c.CategoryName)
            .ToListAsync();

        var visible = _booking.BookableEquipment();

        Cities = await visible
            .Select(e => e.Company.City)
            .Distinct()
            .OrderBy(c => c)
            .ToListAsync();

        var query = visible.AsNoTracking();

        if (!string.IsNullOrWhiteSpace(SearchTerm))
        {
            var term = SearchTerm.Trim();
            query = query.Where(e => e.Name.Contains(term)
                                  || e.Description.Contains(term)
                                  || e.Company.CompanyName.Contains(term)
                                  || e.Category.CategoryName.Contains(term));
        }

        if (CategoryId.HasValue)
        {
            query = query.Where(e => e.CategoryId == CategoryId.Value);
        }

        if (!string.IsNullOrWhiteSpace(City))
        {
            var city = City.Trim();
            query = query.Where(e => e.Company.City == city);
        }

        if (MinRate.HasValue)
        {
            query = query.Where(e => e.DailyRate >= MinRate.Value);
        }

        if (MaxRate.HasValue)
        {
            query = query.Where(e => e.DailyRate <= MaxRate.Value);
        }

        if (InStockOnly)
        {
            query = query.Where(e => e.AvailableQuantity > 0);
        }

        query = Sort switch
        {
            "price-asc" => query.OrderBy(e => e.DailyRate).ThenBy(e => e.Name),
            "price-desc" => query.OrderByDescending(e => e.DailyRate).ThenBy(e => e.Name),
            "name" => query.OrderBy(e => e.Name),
            _ => query.OrderByDescending(e => e.EquipmentId)
        };

        TotalResults = await query.CountAsync();
        TotalPages = Math.Max(1, (int)Math.Ceiling(TotalResults / (double)PageSize));
        CurrentPage = Math.Clamp(CurrentPage, 1, TotalPages);

        Results = await query
            .Include(e => e.Category)
            .Include(e => e.Company)
            .Skip((CurrentPage - 1) * PageSize)
            .Take(PageSize)
            .ToListAsync();
    }

    /// <summary>Route values for the current filters, used to build pagination links.</summary>
    public Dictionary<string, string> RouteFor(int page)
    {
        var values = new Dictionary<string, string> { ["searched"] = "1", ["Sort"] = Sort, ["p"] = page.ToString() };
        if (!string.IsNullOrWhiteSpace(SearchTerm)) values["SearchTerm"] = SearchTerm;
        if (CategoryId.HasValue) values["CategoryId"] = CategoryId.Value.ToString();
        if (!string.IsNullOrWhiteSpace(City)) values["City"] = City;
        if (MinRate.HasValue) values["MinRate"] = MinRate.Value.ToString(System.Globalization.CultureInfo.InvariantCulture);
        if (MaxRate.HasValue) values["MaxRate"] = MaxRate.Value.ToString(System.Globalization.CultureInfo.InvariantCulture);
        if (InStockOnly) values["InStockOnly"] = "true";
        return values;
    }
}
