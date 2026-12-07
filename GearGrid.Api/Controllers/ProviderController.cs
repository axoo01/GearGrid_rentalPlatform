using System.Data;
using GearGrid.Data;
using GearGrid.DTOs.Common;
using GearGrid.DTOs.Provider;
using GearGrid.Models;
using GearGrid.Services;
using GearGrid.Services.Auth;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.ModelBinding;
using Microsoft.EntityFrameworkCore;
using EquipmentModel = GearGrid.Models.Equipment;

namespace GearGrid.Controllers;

[Route("api/[controller]")]
[Authorize(AuthenticationSchemes = JwtBearerDefaults.AuthenticationScheme, Roles = "Provider")]
[ProducesResponseType(typeof(ProblemDetails), StatusCodes.Status401Unauthorized)]
[ProducesResponseType(typeof(ProblemDetails), StatusCodes.Status403Forbidden)]
public sealed class ProviderController : ApiControllerBase
{
    private static readonly string[] AllowedImageExtensions = { ".jpg", ".jpeg", ".png", ".webp" };
    private const long MaxImageBytes = 2 * 1024 * 1024;
    private const string RentedStatus = "Rented";

    private static readonly string[] HistoryStatuses =
    {
        OrderStatuses.Approved, OrderStatuses.Active, OrderStatuses.Completed,
        OrderStatuses.Rejected, OrderStatuses.Cancelled, OrderStatuses.Expired
    };

    private readonly ApplicationDbContext _context;
    private readonly BookingService _booking;
    private readonly IWebHostEnvironment _environment;
    private readonly SecurityEvents _security;

    public ProviderController(ApplicationDbContext context, BookingService booking, IWebHostEnvironment environment, SecurityEvents security)
    {
        _context = context;
        _booking = booking;
        _environment = environment;
        _security = security;
    }

    /// <summary>The provider's company profile. 404 means no profile has been created yet.</summary>
    [HttpGet("company")]
    [ProducesResponseType(typeof(CompanyDto), StatusCodes.Status200OK)]
    [ProducesResponseType(typeof(ProblemDetails), StatusCodes.Status404NotFound)]
    public async Task<ActionResult<CompanyDto>> GetCompany(CancellationToken cancellationToken)
    {
        var userId = CurrentUserId();
        var company = await _context.Companies.AsNoTracking()
            .FirstOrDefaultAsync(item => item.OwnerUserId == userId, cancellationToken);
        return company is null
            ? NotFoundProblem("Create a company profile to start listing equipment.")
            : Ok(MapCompany(company));
    }

    /// <summary>
    /// Creates (201) or updates (200) the company profile. New profiles start Pending. Editing a Rejected
    /// profile sends it back to Pending for another admin review.
    /// </summary>
    [HttpPost("company")]
    [ProducesResponseType(typeof(CompanyDto), StatusCodes.Status200OK)]
    [ProducesResponseType(typeof(CompanyDto), StatusCodes.Status201Created)]
    [ProducesResponseType(typeof(ValidationProblemDetails), StatusCodes.Status400BadRequest)]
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
        else if (company.VerificationStatus == "Rejected")
        {
            // Resubmission: keep AdminNotes so the reviewer can see the previous reason.
            company.VerificationStatus = "Pending";
            company.VerifiedAt = null;
            company.VerifiedByAdminId = null;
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

    /// <summary>All of the company's equipment. 404: no company yet; 409: company not approved yet.</summary>
    [HttpGet("equipment")]
    [ProducesResponseType(typeof(IReadOnlyList<ProviderEquipmentDto>), StatusCodes.Status200OK)]
    [ProducesResponseType(typeof(ProblemDetails), StatusCodes.Status404NotFound)]
    [ProducesResponseType(typeof(ProblemDetails), StatusCodes.Status409Conflict)]
    public async Task<ActionResult<IReadOnlyList<ProviderEquipmentDto>>> GetEquipment(CancellationToken cancellationToken)
    {
        var company = await GetOwnedCompanyAsync(cancellationToken);
        if (company is null)
        {
            return NotFoundProblem("Create a company profile before managing equipment.");
        }

        if (company.VerificationStatus != "Approved")
        {
            return ConflictProblem("Equipment management is available after your company is approved.");
        }

        var items = await _context.Equipment.AsNoTracking()
            .Include(item => item.Category)
            .Where(item => item.CompanyId == company.CompanyId)
            .OrderByDescending(item => item.EquipmentId)
            .ToListAsync(cancellationToken);
        return Ok(await MapEquipmentAsync(items, cancellationToken));
    }

    [HttpGet("equipment/{id:int}")]
    [ProducesResponseType(typeof(ProviderEquipmentDto), StatusCodes.Status200OK)]
    [ProducesResponseType(typeof(ProblemDetails), StatusCodes.Status404NotFound)]
    [ProducesResponseType(typeof(ProblemDetails), StatusCodes.Status409Conflict)]
    public async Task<ActionResult<ProviderEquipmentDto>> GetEquipmentById(int id, CancellationToken cancellationToken)
    {
        var company = await GetApprovedCompanyAsync(cancellationToken);
        if (company is null)
        {
            return ConflictProblem("An approved company profile is required to manage equipment.");
        }

        var dto = await LoadEquipmentDtoAsync(id, company.CompanyId, cancellationToken);
        return dto is null ? NotFoundProblem("Equipment not found.") : Ok(dto);
    }

    [HttpPost("equipment")]
    [Consumes("multipart/form-data")]
    [ProducesResponseType(typeof(ProviderEquipmentDto), StatusCodes.Status201Created)]
    [ProducesResponseType(typeof(ValidationProblemDetails), StatusCodes.Status400BadRequest)]
    [ProducesResponseType(typeof(ProblemDetails), StatusCodes.Status409Conflict)]
    public async Task<ActionResult<ProviderEquipmentDto>> CreateEquipment(
        [FromForm] EquipmentUpsertRequest request,
        CancellationToken cancellationToken)
    {
        var company = await GetApprovedCompanyAsync(cancellationToken);
        if (company is null)
        {
            return ConflictProblem("An approved company profile is required to add equipment.");
        }

        var validation = await ValidateEquipmentRequestAsync(request, false, 0, cancellationToken);
        if (validation is { } error)
        {
            return FieldProblem(error.Field, error.Message);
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
            // Legacy column: availability is computed from orders (BookingService.ReservingOrders).
            AvailableQuantity = request.TotalQuantity,
            Status = "Available",
            SpecificTerms = NormalizeOptional(request.SpecificTerms),
            ImageUrl = imageUrl
        };

        _context.Equipment.Add(item);
        await _context.SaveChangesAsync(cancellationToken);
        var response = await LoadEquipmentDtoAsync(item.EquipmentId, company.CompanyId, cancellationToken);
        return CreatedAtAction(nameof(GetEquipmentById), new { id = item.EquipmentId }, response);
    }

    /// <summary>
    /// Updates an item. <c>status</c> must be Available or Maintenance ("Rented" is treated as Available).
    /// <c>totalQuantity</c> can't go below the peak number of units reserved on any day from today on.
    /// </summary>
    [HttpPut("equipment/{id:int}")]
    [Consumes("multipart/form-data")]
    [ProducesResponseType(typeof(ProviderEquipmentDto), StatusCodes.Status200OK)]
    [ProducesResponseType(typeof(ValidationProblemDetails), StatusCodes.Status400BadRequest)]
    [ProducesResponseType(typeof(ProblemDetails), StatusCodes.Status404NotFound)]
    [ProducesResponseType(typeof(ProblemDetails), StatusCodes.Status409Conflict)]
    public async Task<ActionResult<ProviderEquipmentDto>> UpdateEquipment(
        int id,
        [FromForm] EquipmentUpsertRequest request,
        CancellationToken cancellationToken)
    {
        var company = await GetApprovedCompanyAsync(cancellationToken);
        if (company is null)
        {
            return ConflictProblem("An approved company profile is required to manage equipment.");
        }

        var item = await _context.Equipment
            .FirstOrDefaultAsync(equipment => equipment.EquipmentId == id && equipment.CompanyId == company.CompanyId, cancellationToken);
        if (item is null)
        {
            return NotFoundProblem("Equipment not found.");
        }

        var reservedUnits = await _booking.GetPeakReservedUnitsAsync(item.EquipmentId, DateTime.Today, cancellationToken);
        var validation = await ValidateEquipmentRequestAsync(request, true, reservedUnits, cancellationToken);
        if (validation is { } error)
        {
            return FieldProblem(error.Field, error.Message);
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
        item.AvailableQuantity = request.TotalQuantity;
        item.Status = NormalizeEquipmentStatus(request.Status)!;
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

        return Ok(await LoadEquipmentDtoAsync(item.EquipmentId, company.CompanyId, cancellationToken));
    }

    /// <summary>Deletes an item with no orders. Items with order history return 409; use Maintenance instead.</summary>
    [HttpDelete("equipment/{id:int}")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType(typeof(ProblemDetails), StatusCodes.Status404NotFound)]
    [ProducesResponseType(typeof(ProblemDetails), StatusCodes.Status409Conflict)]
    public async Task<IActionResult> DeleteEquipment(int id, CancellationToken cancellationToken)
    {
        var company = await GetApprovedCompanyAsync(cancellationToken);
        if (company is null)
        {
            return ConflictProblem("An approved company profile is required to manage equipment.");
        }

        var item = await _context.Equipment
            .FirstOrDefaultAsync(equipment => equipment.EquipmentId == id && equipment.CompanyId == company.CompanyId, cancellationToken);
        if (item is null)
        {
            return NotFoundProblem("Equipment not found.");
        }

        if (await _context.RentalOrders.AnyAsync(order => order.EquipmentId == id, cancellationToken))
        {
            return ConflictProblem("This item has rental orders and cannot be deleted. Set it to Maintenance instead.");
        }

        var imageUrl = item.ImageUrl;
        _context.Equipment.Remove(item);
        await _context.SaveChangesAsync(cancellationToken);

        DeleteImageFile(imageUrl);
        return NoContent();
    }

    /// <summary>
    /// The company's orders, newest first. <c>status</c>: <c>pending</c> (default; incoming requests) or
    /// <c>history</c> (Approved, Active, Completed, Rejected, Cancelled, Expired).
    /// </summary>
    [HttpGet("orders")]
    [ProducesResponseType(typeof(PagedResult<ProviderOrderDto>), StatusCodes.Status200OK)]
    [ProducesResponseType(typeof(ValidationProblemDetails), StatusCodes.Status400BadRequest)]
    [ProducesResponseType(typeof(ProblemDetails), StatusCodes.Status409Conflict)]
    public async Task<ActionResult<PagedResult<ProviderOrderDto>>> GetOrders(
        [FromQuery] string? status,
        [FromQuery] int page = 1,
        [FromQuery] int pageSize = Paging.DefaultPageSize,
        CancellationToken cancellationToken = default)
    {
        if (!TryNormalizeFilter(status, new[] { "pending", "history" }, out var filter))
        {
            return FieldProblem("status", "Status must be 'pending' or 'history'.");
        }

        await _booking.ExpireStaleOrdersAsync();
        var company = await GetApprovedCompanyAsync(cancellationToken);
        if (company is null)
        {
            return ConflictProblem("An approved company profile is required to view provider orders.");
        }

        var query = _context.RentalOrders.AsNoTracking()
            .Where(order => order.CompanyId == company.CompanyId);
        query = filter == "history"
            ? query.Where(order => HistoryStatuses.Contains(order.OrderStatus))
            : query.Where(order => order.OrderStatus == OrderStatuses.Pending);

        var result = await query
            .Include(order => order.Renter)
            .Include(order => order.Equipment)
            .Include(order => order.RentalAgreement)
            .OrderByDescending(order => order.CreatedAt)
            .ThenByDescending(order => order.OrderId)
            .ToPagedResultAsync(new PageRequest(page, pageSize), cancellationToken);
        return Ok(result.Select(MapOrder));
    }

    /// <summary>Approves a Pending order. The request body (optional notes for the renter) may be omitted.</summary>
    [HttpPost("orders/{id:int}/approve")]
    [ProducesResponseType(typeof(ProviderOrderDto), StatusCodes.Status200OK)]
    [ProducesResponseType(typeof(ValidationProblemDetails), StatusCodes.Status400BadRequest)]
    [ProducesResponseType(typeof(ProblemDetails), StatusCodes.Status404NotFound)]
    [ProducesResponseType(typeof(ProblemDetails), StatusCodes.Status409Conflict)]
    public Task<IActionResult> ApproveOrder(
        int id,
        [FromBody(EmptyBodyBehavior = EmptyBodyBehavior.Allow)] ProviderOrderActionRequest? request,
        CancellationToken cancellationToken) =>
        HandlePendingOrderAsync(id, request?.Notes, true, cancellationToken);

    /// <summary>Rejects a Pending order. <c>notes</c> (the reason shown to the renter) is required.</summary>
    [HttpPost("orders/{id:int}/reject")]
    [ProducesResponseType(typeof(ProviderOrderDto), StatusCodes.Status200OK)]
    [ProducesResponseType(typeof(ValidationProblemDetails), StatusCodes.Status400BadRequest)]
    [ProducesResponseType(typeof(ProblemDetails), StatusCodes.Status404NotFound)]
    [ProducesResponseType(typeof(ProblemDetails), StatusCodes.Status409Conflict)]
    public Task<IActionResult> RejectOrder(
        int id,
        [FromBody(EmptyBodyBehavior = EmptyBodyBehavior.Allow)] ProviderOrderActionRequest? request,
        CancellationToken cancellationToken) =>
        HandlePendingOrderAsync(id, request?.Notes, false, cancellationToken);

    /// <summary>Marks an Approved order as Active (equipment handed over). No request body.</summary>
    [HttpPost("orders/{id:int}/activate")]
    [ProducesResponseType(typeof(ProviderOrderDto), StatusCodes.Status200OK)]
    [ProducesResponseType(typeof(ProblemDetails), StatusCodes.Status404NotFound)]
    [ProducesResponseType(typeof(ProblemDetails), StatusCodes.Status409Conflict)]
    public Task<IActionResult> ActivateOrder(int id, CancellationToken cancellationToken) =>
        TransitionOrderAsync(id, OrderStatuses.Approved, OrderStatuses.Active, cancellationToken);

    /// <summary>Marks an Active order as Completed (equipment returned). No request body.</summary>
    [HttpPost("orders/{id:int}/complete")]
    [ProducesResponseType(typeof(ProviderOrderDto), StatusCodes.Status200OK)]
    [ProducesResponseType(typeof(ProblemDetails), StatusCodes.Status404NotFound)]
    [ProducesResponseType(typeof(ProblemDetails), StatusCodes.Status409Conflict)]
    public Task<IActionResult> CompleteOrder(int id, CancellationToken cancellationToken) =>
        TransitionOrderAsync(id, OrderStatuses.Active, OrderStatuses.Completed, cancellationToken);

    private async Task<IActionResult> HandlePendingOrderAsync(int id, string? notes, bool approve, CancellationToken cancellationToken)
    {
        if (!approve && string.IsNullOrWhiteSpace(notes))
        {
            return FieldProblem("notes", "Please give a reason for rejecting the order.");
        }

        await using var transaction = await _context.Database.BeginTransactionAsync(IsolationLevel.Serializable, cancellationToken);
        var order = await FindOwnedOrderAsync(id, cancellationToken);
        if (order is null)
        {
            return NotFoundProblem("Order not found.");
        }
        if (order.OrderStatus != OrderStatuses.Pending)
        {
            return ConflictProblem("Only pending orders can be approved or rejected.");
        }

        if (order.ExpiresAt.HasValue && order.ExpiresAt.Value <= DateTime.UtcNow)
        {
            order.OrderStatus = OrderStatuses.Expired;
            await _context.SaveChangesAsync(cancellationToken);
            await transaction.CommitAsync(cancellationToken);
            return ConflictProblem("This booking hold expired after 30 minutes and has been released.");
        }

        if (approve)
        {
            if (order.Equipment.Status == "Maintenance")
            {
                return ConflictProblem("This equipment is in maintenance, so the order cannot be approved.");
            }

            var available = await _booking.GetUnitsAvailableAsync(order.Equipment, order.StartDate, order.EndDate, order.OrderId);
            if (order.Quantity > available)
            {
                return ConflictProblem($"Only {available} unit(s) are available for those dates, but this order needs {order.Quantity}.");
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
            return NotFoundProblem("Order not found.");
        }
        if (order.OrderStatus != from)
        {
            return ConflictProblem($"Only {from} orders can be moved to {to}.");
        }

        order.OrderStatus = to;
        await _context.SaveChangesAsync(cancellationToken);
        return Ok(MapOrder(order));
    }

    private async Task<RentalOrder?> FindOwnedOrderAsync(int id, CancellationToken cancellationToken)
    {
        var userId = CurrentUserId();
        return await _context.RentalOrders
            .Include(order => order.Renter)
            .Include(order => order.Equipment)
            .Include(order => order.RentalAgreement)
            .FirstOrDefaultAsync(order => order.OrderId == id
                && order.Company.OwnerUserId == userId
                && order.Company.VerificationStatus == "Approved", cancellationToken);
    }

    private async Task<Company?> GetOwnedCompanyAsync(CancellationToken cancellationToken)
    {
        var userId = CurrentUserId();
        return await _context.Companies.FirstOrDefaultAsync(company => company.OwnerUserId == userId, cancellationToken);
    }

    private async Task<Company?> GetApprovedCompanyAsync(CancellationToken cancellationToken)
    {
        var userId = CurrentUserId();
        return await _context.Companies.FirstOrDefaultAsync(company => company.OwnerUserId == userId
            && company.VerificationStatus == "Approved", cancellationToken);
    }

    /// <summary>Maps a requested status to the stored value; "Rented" is a derived display status meaning Available.</summary>
    private static string? NormalizeEquipmentStatus(string? status) => status?.Trim() switch
    {
        "Available" or RentedStatus => "Available",
        "Maintenance" => "Maintenance",
        _ => null
    };

    private async Task<(string Field, string Message)?> ValidateEquipmentRequestAsync(
        EquipmentUpsertRequest request,
        bool validateStatus,
        int reservedUnits,
        CancellationToken cancellationToken)
    {
        if (!await _context.Categories.AnyAsync(category => category.CategoryId == request.CategoryId, cancellationToken))
        {
            return ("categoryId", "Choose a valid category.");
        }
        if (validateStatus && NormalizeEquipmentStatus(request.Status) is null)
        {
            return ("status", "Choose Available or Maintenance.");
        }
        if (request.TotalQuantity < reservedUnits)
        {
            return ("totalQuantity", $"Up to {reservedUnits} unit(s) are booked on a single day, so the total cannot be lower than that.");
        }
        if (request.Image is { Length: > 0 })
        {
            var extension = Path.GetExtension(request.Image.FileName).ToLowerInvariant();
            if (!AllowedImageExtensions.Contains(extension))
            {
                return ("image", "Only .jpg, .jpeg, .png or .webp images are allowed.");
            }
            if (request.Image.Length > MaxImageBytes)
            {
                return ("image", "The image must be 2 MB or smaller.");
            }
            if (await ImageSignature.DetectExtensionAsync(request.Image, cancellationToken) is null)
            {
                _security.UploadRejected(CurrentUserId(), request.Image.FileName);
                return ("image", "This file isn't a JPG, PNG or WebP image.");
            }
        }

        return null;
    }

    private async Task<string> SaveImageAsync(IFormFile file, CancellationToken cancellationToken)
    {
        var folder = Path.Combine(_environment.WebRootPath, "images", "equipment");
        Directory.CreateDirectory(folder);
        // The extension comes from the file's content (checked during validation), never from the uploaded name.
        var extension = await ImageSignature.DetectExtensionAsync(file, cancellationToken)
            ?? throw new InvalidOperationException("Validate the image before saving it.");
        var fileName = $"{Guid.NewGuid():N}{extension}";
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

    private async Task<ProviderEquipmentDto?> LoadEquipmentDtoAsync(int id, int companyId, CancellationToken cancellationToken)
    {
        var item = await _context.Equipment.AsNoTracking()
            .Include(equipment => equipment.Category)
            .FirstOrDefaultAsync(equipment => equipment.EquipmentId == id && equipment.CompanyId == companyId, cancellationToken);
        return item is null ? null : (await MapEquipmentAsync(new[] { item }, cancellationToken))[0];
    }

    /// <summary>Maps items with today's availability computed from orders, in one extra query.</summary>
    private async Task<IReadOnlyList<ProviderEquipmentDto>> MapEquipmentAsync(
        IReadOnlyList<EquipmentModel> items,
        CancellationToken cancellationToken)
    {
        var today = DateTime.Today;
        var reserved = await _booking.GetReservedUnitsAsync(
            items.Select(item => item.EquipmentId).ToList(), today, today, cancellationToken);

        return items.Select(item =>
        {
            var available = Math.Max(0, item.TotalQuantity - reserved.GetValueOrDefault(item.EquipmentId));
            return new ProviderEquipmentDto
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
                AvailableQuantity = available,
                Status = item.Status == "Available" && available == 0 ? RentedStatus : item.Status,
                SpecificTerms = item.SpecificTerms,
                ImageUrl = item.ImageUrl
            };
        }).ToList();
    }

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

    private static string? NormalizeOptional(string? value) =>
        string.IsNullOrWhiteSpace(value) ? null : value.Trim();
}
