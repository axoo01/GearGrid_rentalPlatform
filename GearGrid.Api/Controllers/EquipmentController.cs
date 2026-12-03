using GearGrid.Data;
using GearGrid.DTOs.Common;
using GearGrid.DTOs.Equipment;
using GearGrid.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace GearGrid.Controllers;

[Route("api/[controller]")]
[AllowAnonymous]
public sealed class EquipmentController : ApiControllerBase
{
    private readonly ApplicationDbContext _context;
    private readonly BookingService _booking;

    public EquipmentController(ApplicationDbContext context, BookingService booking)
    {
        _context = context;
        _booking = booking;
    }

    /// <summary>
    /// Public catalog of bookable equipment. <c>page</c> and <c>pageSize</c> are clamped (page &gt;= 1,
    /// pageSize 1..50); a page past the end returns empty items. <c>sort</c>: newest (default),
    /// price-asc, price-desc, name. <c>availableQuantity</c> is the number of units free today.
    /// </summary>
    [HttpGet]
    [ProducesResponseType(typeof(PagedResult<EquipmentListItemDto>), StatusCodes.Status200OK)]
    [ProducesResponseType(typeof(ValidationProblemDetails), StatusCodes.Status400BadRequest)]
    public async Task<ActionResult<PagedResult<EquipmentListItemDto>>> GetEquipment(
        [FromQuery] string? keyword,
        [FromQuery] int? categoryId,
        [FromQuery] string? city,
        [FromQuery] decimal? minPrice,
        [FromQuery] decimal? maxPrice,
        [FromQuery] bool inStockOnly = true,
        [FromQuery] string sort = "newest",
        [FromQuery] int page = 1,
        [FromQuery] int pageSize = Paging.DefaultPageSize,
        CancellationToken cancellationToken = default)
    {
        if (minPrice < 0)
        {
            return FieldProblem("minPrice", "Minimum price can't be negative.");
        }

        if (maxPrice < 0)
        {
            return FieldProblem("maxPrice", "Maximum price can't be negative.");
        }

        if (minPrice.HasValue && maxPrice.HasValue && minPrice > maxPrice)
        {
            return FieldProblem("minPrice", "Minimum price can't exceed maximum price.");
        }

        var query = _booking.BookableEquipment().AsNoTracking();

        if (!string.IsNullOrWhiteSpace(keyword))
        {
            var term = keyword.Trim();
            query = query.Where(item => item.Name.Contains(term)
                                     || item.Description.Contains(term)
                                     || item.Company.CompanyName.Contains(term)
                                     || item.Category.CategoryName.Contains(term));
        }

        if (categoryId.HasValue)
        {
            query = query.Where(item => item.CategoryId == categoryId.Value);
        }

        if (!string.IsNullOrWhiteSpace(city))
        {
            var cityFilter = city.Trim();
            query = query.Where(item => item.Company.City == cityFilter);
        }

        if (minPrice.HasValue)
        {
            query = query.Where(item => item.DailyRate >= minPrice.Value);
        }

        if (maxPrice.HasValue)
        {
            query = query.Where(item => item.DailyRate <= maxPrice.Value);
        }

        var today = DateTime.Today;
        if (inStockOnly)
        {
            var reservedToday = _booking.ReservingOrders(today, today);
            query = query.Where(item => item.TotalQuantity >
                (reservedToday.Where(order => order.EquipmentId == item.EquipmentId).Sum(order => (int?)order.Quantity) ?? 0));
        }

        query = sort switch
        {
            "price-asc" => query.OrderBy(item => item.DailyRate).ThenBy(item => item.Name),
            "price-desc" => query.OrderByDescending(item => item.DailyRate).ThenBy(item => item.Name),
            "name" => query.OrderBy(item => item.Name),
            _ => query.OrderByDescending(item => item.EquipmentId)
        };

        var result = await query
            .Include(item => item.Category)
            .Include(item => item.Company)
            .ToPagedResultAsync(new PageRequest(page, pageSize), cancellationToken);

        var reserved = await _booking.GetReservedUnitsAsync(
            result.Items.Select(item => item.EquipmentId).ToList(), today, today, cancellationToken);

        return Ok(result.Select(item => new EquipmentListItemDto
        {
            EquipmentId = item.EquipmentId,
            Name = item.Name,
            Description = item.Description,
            CategoryName = item.Category.CategoryName,
            CompanyName = item.Company.CompanyName,
            City = item.Company.City,
            DailyRate = item.DailyRate,
            SecurityDeposit = item.SecurityDeposit,
            TotalQuantity = item.TotalQuantity,
            AvailableQuantity = Math.Max(0, item.TotalQuantity - reserved.GetValueOrDefault(item.EquipmentId)),
            ImageUrl = item.ImageUrl
        }));
    }

    [HttpGet("categories")]
    [ProducesResponseType(typeof(IReadOnlyList<CategoryDto>), StatusCodes.Status200OK)]
    public async Task<ActionResult<IReadOnlyList<CategoryDto>>> GetCategories(CancellationToken cancellationToken)
    {
        var categories = await _context.Categories
            .AsNoTracking()
            .OrderBy(category => category.CategoryName)
            .Select(category => new CategoryDto
            {
                CategoryId = category.CategoryId,
                CategoryName = category.CategoryName
            })
            .ToListAsync(cancellationToken);

        return Ok(categories);
    }

    /// <summary>
    /// Sorted, distinct cities that currently have bookable equipment (approved companies, items not in
    /// maintenance). Use it to populate the catalog city filter; pass a value back as <c>?city=</c>.
    /// </summary>
    [HttpGet("cities")]
    [ProducesResponseType(typeof(IReadOnlyList<string>), StatusCodes.Status200OK)]
    public async Task<ActionResult<IReadOnlyList<string>>> GetCities(CancellationToken cancellationToken)
    {
        var cities = await _booking.BookableEquipment()
            .AsNoTracking()
            .Select(item => item.Company.City.Trim())
            .Where(city => city != "")
            .Distinct()
            .ToListAsync(cancellationToken);

        // Sort and de-duplicate in memory with a culture-invariant, case-insensitive comparer so
        // "kigali" and "Kigali" don't appear twice regardless of the database collation.
        return Ok(cities
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .Order(StringComparer.OrdinalIgnoreCase)
            .ToList());
    }

    /// <summary>
    /// One bookable item. Pass both <c>startDate</c> and <c>endDate</c> to get <c>availableQuantity</c>
    /// for that rental period; otherwise it is the number of units free today.
    /// </summary>
    [HttpGet("{id:int}")]
    [ProducesResponseType(typeof(EquipmentDetailDto), StatusCodes.Status200OK)]
    [ProducesResponseType(typeof(ProblemDetails), StatusCodes.Status400BadRequest)]
    [ProducesResponseType(typeof(ProblemDetails), StatusCodes.Status404NotFound)]
    public async Task<ActionResult<EquipmentDetailDto>> GetEquipmentById(
        int id,
        [FromQuery] DateTime? startDate,
        [FromQuery] DateTime? endDate,
        CancellationToken cancellationToken)
    {
        if (startDate.HasValue != endDate.HasValue)
        {
            return BadRequestProblem("Provide both startDate and endDate to check availability for a rental period.");
        }

        var item = await _booking.BookableEquipment()
            .AsNoTracking()
            .Include(equipment => equipment.Category)
            .Include(equipment => equipment.Company)
            .FirstOrDefaultAsync(equipment => equipment.EquipmentId == id, cancellationToken);

        if (item is null)
        {
            return NotFoundProblem("This equipment doesn't exist or isn't available to book.");
        }

        var start = startDate ?? DateTime.Today;
        var end = endDate ?? start;
        var validationError = BookingService.ValidateRequest(start, end, 1, DateTime.Today);
        if (validationError is not null)
        {
            return BadRequestProblem(validationError);
        }

        var availableQuantity = await _booking.GetUnitsAvailableAsync(item, start, end);
        return Ok(new EquipmentDetailDto
        {
            EquipmentId = item.EquipmentId,
            Name = item.Name,
            Description = item.Description,
            CategoryName = item.Category.CategoryName,
            CompanyName = item.Company.CompanyName,
            City = item.Company.City,
            CompanyTerms = item.Company.DefaultTermsAndConditions,
            DailyRate = item.DailyRate,
            SecurityDeposit = item.SecurityDeposit,
            TotalQuantity = item.TotalQuantity,
            AvailableQuantity = availableQuantity,
            ImageUrl = item.ImageUrl,
            SpecificTerms = item.SpecificTerms,
            Status = item.Status
        });
    }
}
