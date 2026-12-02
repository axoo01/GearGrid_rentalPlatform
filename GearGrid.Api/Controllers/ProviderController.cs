using System.Data;
using System.Security.Claims;
using GearGrid.Data;
using GearGrid.DTOs.Provider;
using GearGrid.Models;
using GearGrid.Services;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using EquipmentModel = GearGrid.Models.Equipment;

namespace GearGrid.Controllers;

[ApiController]
[Route("api/[controller]")]
[Authorize(AuthenticationSchemes = JwtBearerDefaults.AuthenticationScheme, Roles = "Provider")]
public sealed class ProviderController : ControllerBase
{
    private static readonly string[] AllowedImageExtensions = { ".jpg", ".jpeg", ".png", ".webp" };
    private const long MaxImageBytes = 2 * 1024 * 1024;

    private readonly ApplicationDbContext _context;
    private readonly BookingService _booking;
    private readonly IWebHostEnvironment _environment;

    public ProviderController(ApplicationDbContext context, BookingService booking, IWebHostEnvironment environment)
    {
        _context = context;
        _booking = booking;
        _environment = environment;
    }

    [HttpGet("company")]
    public async Task<ActionResult<CompanyDto>> GetCompany(CancellationToken cancellationToken)
    {
        var company = await _context.Companies.AsNoTracking()
            .FirstOrDefaultAsync(item => item.OwnerUserId == CurrentUserId(), cancellationToken);
        return company is null ? NotFound() : Ok(MapCompany(company));
    }

    [HttpPost("company")]
    public async Task<ActionResult<CompanyDto>> UpsertCompany(CompanyUpsertRequest request, CancellationToken cancellationToken)
    {
        var userId = CurrentUserId();
        var company = await _context.Companies
            .FirstOrDefaultAsync(item => item.OwnerUserId == userId, cancellationToken);
        var created = company is null;
        if (company is null)
        {
            company = new Company
            {
                OwnerUserId = userId,
                VerificationStatus = "Pending",
                CreatedAt = DateTime.UtcNow
            };
            _context.Companies.Add(company);
        }

        company.CompanyName = request.CompanyName.Trim();
        company.RegistrationNumber = request.RegistrationNumber.Trim();
        company.Description = request.Description.Trim();
        company.BusinessPhone = request.BusinessPhone.Trim();
        company.BusinessEmail = request.BusinessEmail.Trim();
        company.City = request.City.Trim();
        company.PhysicalAddress = request.PhysicalAddress.Trim();
        company.DefaultTermsAndConditions = request.DefaultTermsAndConditions.Trim();

        await _context.SaveChangesAsync(cancellationToken);
        var response = MapCompany(company);
        return created ? CreatedAtAction(nameof(GetCompany), response) : Ok(response);
    }

    [HttpGet("equipment")]
    public async Task<ActionResult<IReadOnlyList<ProviderEquipmentDto>>> GetEquipment(CancellationToken cancellationToken)
    {
        var company = await GetOwnedCompanyAsync(cancellationToken);
        if (company is null)
        {
            return NotFound(new { message = "Create a company profile before managing equipment." });
        }

        if (company.VerificationStatus != "Approved")
        {
            return Conflict(new { message = "Equipment management is available after your company is approved." });
        }

        var items = await _context.Equipment.AsNoTracking()
            .Where(item => item.CompanyId == company.CompanyId)
            .OrderByDescending(item => item.EquipmentId)
            .Select(item => new ProviderEquipmentDto
            {
                EquipmentId = item.EquipmentId,
                CategoryId = item.CategoryId,
                CategoryName = item.Category.CategoryName,
                Name = item.Name,
                SerialOrAssetCode = item.SerialOrAssetCode,
                Description = item.Description,
                DailyRate = item.DailyRate,
                SecurityDeposit = item.SecurityDeposit,
                TotalQuantity = item.TotalQuantity,
                AvailableQuantity = item.AvailableQuantity,
                Status = item.Status,
                SpecificTerms = item.SpecificTerms,
                ImageUrl = item.ImageUrl
            })
            .ToListAsync(cancellationToken);
        return Ok(items);
    }

    [HttpPost("equipment")]
    [Consumes("multipart/form-data")]
    public async Task<ActionResult<ProviderEquipmentDto>> CreateEquipment(
        [FromForm] EquipmentUpsertRequest request,
        CancellationToken cancellationToken)
    {
        var company = await GetApprovedCompanyAsync(cancellationToken);
        if (company is null)
        {
            return Conflict(new { message = "An approved company profile is required to add equipment." });
        }

        var validation = await ValidateEquipmentRequestAsync(request, false, 0, cancellationToken);
        if (validation is not null)
        {
            return BadRequest(new { message = validation });
        }

        string? imageUrl = null;
        if (request.Image is { Length: > 0 })
        {
            imageUrl = await SaveImageAsync(request.Image, cancellationToken);
        }

        var item = new EquipmentModel
        {
            CompanyId = company.CompanyId,
            CategoryId = request.CategoryId,
            Name = request.Name.Trim(),
            SerialOrAssetCode = request.SerialOrAssetCode.Trim(),
            Description = request.Description.Trim(),
            DailyRate = request.DailyRate,
            SecurityDeposit = request.SecurityDeposit,
            TotalQuantity = request.TotalQuantity,
            AvailableQuantity = request.TotalQuantity,
            Status = "Available",
            SpecificTerms = NormalizeOptional(request.SpecificTerms),
            ImageUrl = imageUrl
        };

        _context.Equipment.Add(item);
        await _context.SaveChangesAsync(cancellationToken);
        var response = await LoadEquipmentDtoAsync(item.EquipmentId, cancellationToken);
        return CreatedAtAction(nameof(GetEquipment), null, response);
    }

    [HttpPut("equipment/{id:int}")]
    [Consumes("multipart/form-data")]
    public async Task<ActionResult<ProviderEquipmentDto>> UpdateEquipment(
        int id,
        [FromForm] EquipmentUpsertRequest request,
        CancellationToken cancellationToken)
    {
        var company = await GetApprovedCompanyAsync(cancellationToken);
        if (company is null)
        {
            return Conflict(new { message = "An approved company profile is required to manage equipment." });
        }

        var item = await _context.Equipment
            .FirstOrDefaultAsync(equipment => equipment.EquipmentId == id && equipment.CompanyId == company.CompanyId, cancellationToken);
        if (item is null)
        {
            return NotFound();
        }

        var rentedUnits = item.TotalQuantity - item.AvailableQuantity;
        var validation = await ValidateEquipmentRequestAsync(request, true, rentedUnits, cancellationToken);
        if (validation is not null)
        {
            return BadRequest(new { message = validation });
        }

        var oldImageUrl = item.ImageUrl;
        string? newImageUrl = null;
        if (request.Image is { Length: > 0 })
        {
            newImageUrl = await SaveImageAsync(request.Image, cancellationToken);
        }

        item.CategoryId = request.CategoryId;
        item.Name = request.Name.Trim();
        item.SerialOrAssetCode = request.SerialOrAssetCode.Trim();
        item.Description = request.Description.Trim();
        item.DailyRate = request.DailyRate;
        item.SecurityDeposit = request.SecurityDeposit;
        item.TotalQuantity = request.TotalQuantity;
        item.AvailableQuantity = request.TotalQuantity - rentedUnits;
        item.Status = request.Status == "Available" && item.AvailableQuantity == 0 ? "Rented" : request.Status!;
        item.SpecificTerms = NormalizeOptional(request.SpecificTerms);
        if (newImageUrl is not null)
        {
            item.ImageUrl = newImageUrl;
        }

        await _context.SaveChangesAsync(cancellationToken);
        if (newImageUrl is not null)
        {
            DeleteImageFile(oldImageUrl);
        }

        return Ok(await LoadEquipmentDtoAsync(item.EquipmentId, cancellationToken));
    }

    [HttpDelete("equipment/{id:int}")]
    public async Task<IActionResult> DeleteEquipment(int id, CancellationToken cancellationToken)
    {
        var company = await GetApprovedCompanyAsync(cancellationToken);
        if (company is null)
        {
            return Conflict(new { message = "An approved company profile is required to manage equipment." });
        }

        var item = await _context.Equipment
            .FirstOrDefaultAsync(equipment => equipment.EquipmentId == id && equipment.CompanyId == company.CompanyId, cancellationToken);
        if (item is null)
        {
            return NotFound();
        }

        var imageUrl = item.ImageUrl;
        _context.Equipment.Remove(item);
        try
        {
            await _context.SaveChangesAsync(cancellationToken);
        }
        catch (DbUpdateException)
        {
            return Conflict(new { message = "This item has rental orders and cannot be deleted. Set it to Maintenance instead." });
        }

        DeleteImageFile(imageUrl);
        return NoContent();
    }

    [HttpGet("orders")]
    public async Task<ActionResult<ProviderOrdersDto>> GetOrders(CancellationToken cancellationToken)
    {
        await _booking.ExpireStaleOrdersAsync();
        var company = await GetApprovedCompanyAsync(cancellationToken);
        if (company is null)
        {
            return Conflict(new { message = "An approved company profile is required to view provider orders." });
        }

        var orders = await _context.RentalOrders.AsNoTracking()
            .Where(order => order.CompanyId == company.CompanyId)
            .Include(order => order.Renter)
            .Include(order => order.Equipment)
            .Include(order => order.RentalAgreement)
            .OrderByDescending(order => order.CreatedAt)
            .ToListAsync(cancellationToken);

        var historyStatuses = new[]
        {
            OrderStatuses.Approved, OrderStatuses.Active, OrderStatuses.Completed,
            OrderStatuses.Rejected, OrderStatuses.Expired
        };
        return Ok(new ProviderOrdersDto
        {
            Incoming = orders.Where(order => order.OrderStatus == OrderStatuses.Pending).Select(MapOrder).ToList(),
            History = orders.Where(order => historyStatuses.Contains(order.OrderStatus)).Select(MapOrder).ToList()
        });
    }

    [HttpPost("orders/{id:int}/approve")]
    public Task<IActionResult> ApproveOrder(int id, [FromBody] ProviderOrderActionRequest request, CancellationToken cancellationToken) =>
        HandlePendingOrderAsync(id, request.Notes, true, cancellationToken);

    [HttpPost("orders/{id:int}/reject")]
    public Task<IActionResult> RejectOrder(int id, [FromBody] ProviderOrderActionRequest request, CancellationToken cancellationToken) =>
        HandlePendingOrderAsync(id, request.Notes, false, cancellationToken);

    [HttpPost("orders/{id:int}/activate")]
    public Task<IActionResult> ActivateOrder(int id, CancellationToken cancellationToken) =>
        TransitionOrderAsync(id, OrderStatuses.Approved, OrderStatuses.Active, cancellationToken);

    [HttpPost("orders/{id:int}/complete")]
    public Task<IActionResult> CompleteOrder(int id, CancellationToken cancellationToken) =>
        TransitionOrderAsync(id, OrderStatuses.Active, OrderStatuses.Completed, cancellationToken);

    private async Task<IActionResult> HandlePendingOrderAsync(int id, string? notes, bool approve, CancellationToken cancellationToken)
    {
        if (notes?.Length > 1000)
        {
            return BadRequest(new { message = "The note is too long (1000 characters maximum)." });
        }
        if (!approve && string.IsNullOrWhiteSpace(notes))
        {
            return BadRequest(new { message = "Please give a reason for rejecting the order." });
        }

        await using var transaction = await _context.Database.BeginTransactionAsync(IsolationLevel.Serializable, cancellationToken);
        var order = await FindOwnedOrderAsync(id, cancellationToken);
        if (order is null)
        {
            return NotFound();
        }
        if (order.OrderStatus != OrderStatuses.Pending)
        {
            return Conflict(new { message = "Only pending orders can be approved or rejected." });
        }

        if (order.ExpiresAt.HasValue && order.ExpiresAt.Value <= DateTime.UtcNow)
        {
            order.OrderStatus = OrderStatuses.Expired;
            await _context.SaveChangesAsync(cancellationToken);
            await transaction.CommitAsync(cancellationToken);
            return Conflict(new { message = "This booking hold expired after 30 minutes and has been released." });
        }

        if (approve)
        {
            if (order.Equipment.Status == "Maintenance")
            {
                return Conflict(new { message = "This equipment is in maintenance, so the order cannot be approved." });
            }

            var available = await _booking.GetUnitsAvailableAsync(order.Equipment, order.StartDate, order.EndDate, order.OrderId);
            if (order.Quantity > available)
            {
                return Conflict(new { message = $"Only {available} unit(s) are available for those dates, but this order needs {order.Quantity}." });
            }

            order.OrderStatus = OrderStatuses.Approved;
            order.ProviderNotes = NormalizeOptional(notes);
        }
        else
        {
            order.OrderStatus = OrderStatuses.Rejected;
            order.ProviderNotes = notes!.Trim();
        }

        await _context.SaveChangesAsync(cancellationToken);
        await transaction.CommitAsync(cancellationToken);
        return Ok(MapOrder(order));
    }

    private async Task<IActionResult> TransitionOrderAsync(int id, string from, string to, CancellationToken cancellationToken)
    {
        var order = await FindOwnedOrderAsync(id, cancellationToken);
        if (order is null)
        {
            return NotFound();
        }
        if (order.OrderStatus != from)
        {
            return Conflict(new { message = $"Only {from} orders can be moved to {to}." });
        }

        order.OrderStatus = to;
        await _context.SaveChangesAsync(cancellationToken);
        return Ok(MapOrder(order));
    }

    private async Task<RentalOrder?> FindOwnedOrderAsync(int id, CancellationToken cancellationToken) =>
        await _context.RentalOrders
            .Include(order => order.Renter)
            .Include(order => order.Equipment)
            .Include(order => order.RentalAgreement)
            .FirstOrDefaultAsync(order => order.OrderId == id
                && order.Company.OwnerUserId == CurrentUserId()
                && order.Company.VerificationStatus == "Approved", cancellationToken);

    private async Task<Company?> GetOwnedCompanyAsync(CancellationToken cancellationToken) =>
        await _context.Companies.FirstOrDefaultAsync(company => company.OwnerUserId == CurrentUserId(), cancellationToken);

    private async Task<Company?> GetApprovedCompanyAsync(CancellationToken cancellationToken) =>
        await _context.Companies.FirstOrDefaultAsync(company => company.OwnerUserId == CurrentUserId()
            && company.VerificationStatus == "Approved", cancellationToken);

    private async Task<string?> ValidateEquipmentRequestAsync(
        EquipmentUpsertRequest request,
        bool validateStatus,
        int rentedUnits,
        CancellationToken cancellationToken)
    {
        if (!await _context.Categories.AnyAsync(category => category.CategoryId == request.CategoryId, cancellationToken))
        {
            return "Choose a valid category.";
        }
        if (validateStatus && request.Status is not ("Available" or "Maintenance"))
        {
            return "Choose Available or Maintenance.";
        }
        if (request.TotalQuantity < rentedUnits)
        {
            return $"{rentedUnits} unit(s) are currently rented, so the total cannot be lower than that.";
        }
        if (request.Image is { Length: > 0 })
        {
            var extension = Path.GetExtension(request.Image.FileName).ToLowerInvariant();
            if (!AllowedImageExtensions.Contains(extension))
            {
                return "Only .jpg, .jpeg, .png or .webp images are allowed.";
            }
            if (request.Image.Length > MaxImageBytes)
            {
                return "The image must be 2 MB or smaller.";
            }
        }

        return null;
    }

    private async Task<string> SaveImageAsync(IFormFile file, CancellationToken cancellationToken)
    {
        var folder = Path.Combine(_environment.WebRootPath, "images", "equipment");
        Directory.CreateDirectory(folder);
        var fileName = $"{Guid.NewGuid():N}{Path.GetExtension(file.FileName).ToLowerInvariant()}";
        var path = Path.Combine(folder, fileName);
        await using var stream = System.IO.File.Create(path);
        await file.CopyToAsync(stream, cancellationToken);
        return $"/images/equipment/{fileName}";
    }

    private void DeleteImageFile(string? imageUrl)
    {
        if (string.IsNullOrEmpty(imageUrl) || !imageUrl.StartsWith("/images/equipment/", StringComparison.Ordinal))
        {
            return;
        }

        var path = Path.Combine(_environment.WebRootPath, "images", "equipment", Path.GetFileName(imageUrl));
        if (System.IO.File.Exists(path))
        {
            System.IO.File.Delete(path);
        }
    }

    private async Task<ProviderEquipmentDto> LoadEquipmentDtoAsync(int id, CancellationToken cancellationToken) =>
        await _context.Equipment.AsNoTracking()
            .Where(item => item.EquipmentId == id)
            .Select(item => new ProviderEquipmentDto
            {
                EquipmentId = item.EquipmentId,
                CategoryId = item.CategoryId,
                CategoryName = item.Category.CategoryName,
                Name = item.Name,
                SerialOrAssetCode = item.SerialOrAssetCode,
                Description = item.Description,
                DailyRate = item.DailyRate,
                SecurityDeposit = item.SecurityDeposit,
                TotalQuantity = item.TotalQuantity,
                AvailableQuantity = item.AvailableQuantity,
                Status = item.Status,
                SpecificTerms = item.SpecificTerms,
                ImageUrl = item.ImageUrl
            }).FirstAsync(cancellationToken);

    private static CompanyDto MapCompany(Company company) => new()
    {
        CompanyId = company.CompanyId,
        CompanyName = company.CompanyName,
        RegistrationNumber = company.RegistrationNumber,
        Description = company.Description,
        BusinessPhone = company.BusinessPhone,
        BusinessEmail = company.BusinessEmail,
        City = company.City,
        PhysicalAddress = company.PhysicalAddress,
        LogoUrl = company.LogoUrl,
        DefaultTermsAndConditions = company.DefaultTermsAndConditions,
        VerificationStatus = company.VerificationStatus,
        AdminNotes = company.AdminNotes,
        VerifiedAt = company.VerifiedAt,
        CreatedAt = company.CreatedAt
    };

    private static ProviderOrderDto MapOrder(RentalOrder order) => new()
    {
        OrderId = order.OrderId,
        OrderReference = order.OrderReference,
        RenterUserId = order.RenterUserId,
        RenterName = order.Renter.FullName,
        RenterEmail = order.Renter.Email,
        EquipmentId = order.EquipmentId,
        EquipmentName = order.Equipment.Name,
        Quantity = order.Quantity,
        StartDate = order.StartDate,
        EndDate = order.EndDate,
        TotalDays = order.TotalDays,
        TotalAmount = order.TotalAmount,
        Status = order.OrderStatus,
        ExpiresAt = order.ExpiresAt,
        ProviderNotes = order.ProviderNotes,
        CreatedAt = order.CreatedAt,
        AgreementText = order.RentalAgreement?.ContractSnapshotText
    };

    private int CurrentUserId()
    {
        var claim = User.FindFirstValue(ClaimTypes.NameIdentifier);
        if (!int.TryParse(claim, out var userId))
        {
            throw new InvalidOperationException("The authenticated provider token has no valid user identifier.");
        }
        return userId;
    }

    private static string? NormalizeOptional(string? value) =>
        string.IsNullOrWhiteSpace(value) ? null : value.Trim();
}
