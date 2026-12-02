using GearGrid.Data;
using GearGrid.DTOs.Equipment;
using GearGrid.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace GearGrid.Controllers;

[ApiController]
[Route("api/[controller]")]
[AllowAnonymous]
public sealed class EquipmentController : ControllerBase
{
    private const int DefaultPageSize = 12;
    private const int MaximumPageSize = 100;

    private readonly ApplicationDbContext _context;
    private readonly BookingService _booking;

    public EquipmentController(ApplicationDbContext context, BookingService booking)
    {
        _context = context;
        _booking = booking;
    }

    [HttpGet]
    public async Task<ActionResult<EquipmentListResponse>> GetEquipment(
        [FromQuery] string? keyword,
        [FromQuery] int? categoryId,
        [FromQuery] string? city,
        [FromQuery] decimal? minPrice,
        [FromQuery] decimal? maxPrice,
        [FromQuery] bool inStockOnly = true,
        [FromQuery] string sort = "newest",
        [FromQuery] int page = 1,
        [FromQuery] int pageSize = DefaultPageSize,
        CancellationToken cancellationToken = default)
    {
        if (minPrice < 0 || maxPrice < 0 || (minPrice.HasValue && maxPrice.HasValue && minPrice > maxPrice))
        {
            return BadRequest(new { message = "Price filters must be non-negative and minimum price cannot exceed maximum price." });
        }

        if (page < 1 || pageSize < 1 || pageSize > MaximumPageSize)
        {
            return BadRequest(new { message = $"Page must be positive and pageSize must be between 1 and {MaximumPageSize}." });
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

        if (inStockOnly)
        {
            query = query.Where(item => item.AvailableQuantity > 0);
        }

        query = sort switch
        {
            "price-asc" => query.OrderBy(item => item.DailyRate).ThenBy(item => item.Name),
            "price-desc" => query.OrderByDescending(item => item.DailyRate).ThenBy(item => item.Name),
            "name" => query.OrderBy(item => item.Name),
            "newest" => query.OrderByDescending(item => item.EquipmentId),
            _ => query.OrderByDescending(item => item.EquipmentId)
        };

        var totalResults = await query.CountAsync(cancellationToken);
        var totalPages = Math.Max(1, (int)Math.Ceiling(totalResults / (double)pageSize));
        page = Math.Min(page, totalPages);

        var equipment = await query
            .Include(item => item.Category)
            .Include(item => item.Company)
            .Skip((page - 1) * pageSize)
            .Take(pageSize)
            .ToListAsync(cancellationToken);

        var items = new List<EquipmentListItemDto>(equipment.Count);
        foreach (var item in equipment)
        {
            items.Add(new EquipmentListItemDto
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
                AvailableQuantity = await _booking.GetUnitsAvailableAsync(item, DateTime.Today, DateTime.Today),
                ImageUrl = item.ImageUrl
            });
        }

        return Ok(new EquipmentListResponse
        {
            Items = items,
            TotalResults = totalResults,
            Page = page,
            PageSize = pageSize,
            TotalPages = totalPages
        });
    }

    [HttpGet("categories")]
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

    [HttpGet("{id:int}")]
    public async Task<ActionResult<EquipmentDetailDto>> GetEquipmentById(
        int id,
        [FromQuery] DateTime? startDate,
        [FromQuery] DateTime? endDate,
        CancellationToken cancellationToken)
    {
        if (startDate.HasValue != endDate.HasValue)
        {
            return BadRequest(new { message = "Provide both startDate and endDate to check availability for a rental period." });
        }

        var item = await _booking.BookableEquipment()
            .AsNoTracking()
            .Include(equipment => equipment.Category)
            .Include(equipment => equipment.Company)
            .FirstOrDefaultAsync(equipment => equipment.EquipmentId == id, cancellationToken);

        if (item is null)
        {
            return NotFound();
        }

        var start = startDate ?? DateTime.Today;
        var end = endDate ?? start;
        var validationError = BookingService.ValidateRequest(start, end, 1, DateTime.Today);
        if (validationError is not null)
        {
            return BadRequest(new { message = validationError });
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
