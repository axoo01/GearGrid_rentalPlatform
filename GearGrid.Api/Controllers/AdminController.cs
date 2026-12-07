using System.Linq.Expressions;
using GearGrid.Data;
using GearGrid.DTOs.Admin;
using GearGrid.DTOs.Common;
using GearGrid.Models;
using GearGrid.Services;
using GearGrid.Services.Auth;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.ModelBinding;
using Microsoft.EntityFrameworkCore;

namespace GearGrid.Controllers;

[Route("api/[controller]")]
[Authorize(AuthenticationSchemes = JwtBearerDefaults.AuthenticationScheme, Roles = "Admin")]
[ProducesResponseType(typeof(ProblemDetails), StatusCodes.Status401Unauthorized)]
[ProducesResponseType(typeof(ProblemDetails), StatusCodes.Status403Forbidden)]
public sealed class AdminController : ApiControllerBase
{
    private static readonly string[] Roles = { "Renter", "Provider", "Admin" };
    private static readonly string[] CompanyStatuses = { "Pending", "Approved", "Rejected" };

    private readonly ApplicationDbContext _context;
    private readonly BookingService _booking;

    public AdminController(ApplicationDbContext context, BookingService booking)
    {
        _context = context;
        _booking = booking;
    }

    [HttpGet("stats")]
    [ProducesResponseType(typeof(AdminStatsDto), StatusCodes.Status200OK)]
    public async Task<ActionResult<AdminStatsDto>> GetStats(CancellationToken cancellationToken) =>
        Ok(new AdminStatsDto
        {
            UserCount = await _context.Users.CountAsync(cancellationToken),
            CompanyCount = await _context.Companies.CountAsync(cancellationToken),
            EquipmentCount = await _context.Equipment.CountAsync(cancellationToken),
            OrderCount = await _context.RentalOrders.CountAsync(cancellationToken)
        });

    [HttpGet("categories")]
    [ProducesResponseType(typeof(IReadOnlyList<AdminCategoryDto>), StatusCodes.Status200OK)]
    public async Task<ActionResult<IReadOnlyList<AdminCategoryDto>>> GetCategories(CancellationToken cancellationToken)
    {
        var categories = await _context.Categories.AsNoTracking()
            .OrderBy(category => category.CategoryName)
            .Select(category => new AdminCategoryDto
            {
                CategoryId = category.CategoryId,
                CategoryName = category.CategoryName,
                Description = category.Description,
                EquipmentCount = category.EquipmentItems.Count
            })
            .ToListAsync(cancellationToken);
        return Ok(categories);
    }

    [HttpPost("categories")]
    [ProducesResponseType(typeof(AdminCategoryDto), StatusCodes.Status201Created)]
    [ProducesResponseType(typeof(ValidationProblemDetails), StatusCodes.Status400BadRequest)]
    [ProducesResponseType(typeof(ProblemDetails), StatusCodes.Status409Conflict)]
    public async Task<ActionResult<AdminCategoryDto>> CreateCategory(CategoryRequest request, CancellationToken cancellationToken)
    {
        var name = request.CategoryName.Trim();
        if (await _context.Categories.AnyAsync(category => category.CategoryName == name, cancellationToken))
        {
            return ConflictProblem("A category with this name already exists.");
        }

        var category = new Category
        {
            CategoryName = name,
            Description = NormalizeOptional(request.Description)
        };
        _context.Categories.Add(category);
        await _context.SaveChangesAsync(cancellationToken);
        return CreatedAtAction(nameof(GetCategories), new AdminCategoryDto
        {
            CategoryId = category.CategoryId,
            CategoryName = category.CategoryName,
            Description = category.Description,
            EquipmentCount = 0
        });
    }

    [HttpPut("categories/{id:int}")]
    [ProducesResponseType(typeof(AdminCategoryDto), StatusCodes.Status200OK)]
    [ProducesResponseType(typeof(ValidationProblemDetails), StatusCodes.Status400BadRequest)]
    [ProducesResponseType(typeof(ProblemDetails), StatusCodes.Status404NotFound)]
    [ProducesResponseType(typeof(ProblemDetails), StatusCodes.Status409Conflict)]
    public async Task<ActionResult<AdminCategoryDto>> UpdateCategory(int id, CategoryRequest request, CancellationToken cancellationToken)
    {
        var category = await _context.Categories.FindAsync([id], cancellationToken);
        if (category is null)
        {
            return NotFoundProblem("Category not found.");
        }

        var name = request.CategoryName.Trim();
        if (await _context.Categories.AnyAsync(item => item.CategoryId != id && item.CategoryName == name, cancellationToken))
        {
            return ConflictProblem("A category with this name already exists.");
        }

        category.CategoryName = name;
        category.Description = NormalizeOptional(request.Description);
        await _context.SaveChangesAsync(cancellationToken);
        var equipmentCount = await _context.Equipment.CountAsync(item => item.CategoryId == id, cancellationToken);
        return Ok(new AdminCategoryDto
        {
            CategoryId = category.CategoryId,
            CategoryName = category.CategoryName,
            Description = category.Description,
            EquipmentCount = equipmentCount
        });
    }

    [HttpDelete("categories/{id:int}")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType(typeof(ProblemDetails), StatusCodes.Status404NotFound)]
    [ProducesResponseType(typeof(ProblemDetails), StatusCodes.Status409Conflict)]
    public async Task<IActionResult> DeleteCategory(int id, CancellationToken cancellationToken)
    {
        var category = await _context.Categories.FindAsync([id], cancellationToken);
        if (category is null)
        {
            return NotFoundProblem("Category not found.");
        }

        if (await _context.Equipment.AnyAsync(item => item.CategoryId == id, cancellationToken))
        {
            return ConflictProblem("This category can't be deleted because equipment is assigned to it.");
        }

        _context.Categories.Remove(category);
        await _context.SaveChangesAsync(cancellationToken);
        return NoContent();
    }

    /// <summary>Users ordered by name. <c>role</c>: Renter, Provider or Admin. <c>search</c> matches name or email.</summary>
    [HttpGet("users")]
    [ProducesResponseType(typeof(PagedResult<AdminUserDto>), StatusCodes.Status200OK)]
    [ProducesResponseType(typeof(ValidationProblemDetails), StatusCodes.Status400BadRequest)]
    public async Task<ActionResult<PagedResult<AdminUserDto>>> GetUsers(
        [FromQuery] string? role,
        [FromQuery] string? search,
        [FromQuery] int page = 1,
        [FromQuery] int pageSize = Paging.DefaultPageSize,
        CancellationToken cancellationToken = default)
    {
        if (!TryNormalizeFilter(role, Roles, out var roleFilter))
        {
            return FieldProblem("role", "Role must be Renter, Provider or Admin.");
        }

        var query = _context.Users.AsNoTracking();
        if (roleFilter is not null)
        {
            query = query.Where(user => user.Role == roleFilter);
        }

        if (!string.IsNullOrWhiteSpace(search))
        {
            var term = search.Trim();
            query = query.Where(user => user.FullName.Contains(term) || user.Email.Contains(term));
        }

        return Ok(await query
            .OrderBy(user => user.FullName)
            .ThenBy(user => user.UserId)
            .Select(user => new AdminUserDto
            {
                UserId = user.UserId,
                FullName = user.FullName,
                Email = user.Email,
                PhoneNumber = user.PhoneNumber,
                NationalIdOrPassport = user.NationalIdOrPassport,
                Role = user.Role,
                CreatedAt = user.CreatedAt,
                TwoFactorEnabled = user.TwoFactorEnabled
            })
            .ToPagedResultAsync(new PageRequest(page, pageSize), cancellationToken));
    }

    /// <summary>Companies ordered by name. <c>status=Pending</c> gives the approval queue.</summary>
    [HttpGet("companies")]
    [ProducesResponseType(typeof(PagedResult<AdminCompanyDto>), StatusCodes.Status200OK)]
    [ProducesResponseType(typeof(ValidationProblemDetails), StatusCodes.Status400BadRequest)]
    public async Task<ActionResult<PagedResult<AdminCompanyDto>>> GetCompanies(
        [FromQuery] string? status,
        [FromQuery] int page = 1,
        [FromQuery] int pageSize = Paging.DefaultPageSize,
        CancellationToken cancellationToken = default)
    {
        if (!TryNormalizeFilter(status, CompanyStatuses, out var statusFilter))
        {
            return FieldProblem("status", "Status must be Pending, Approved or Rejected.");
        }

        var query = _context.Companies.AsNoTracking();
        if (statusFilter is not null)
        {
            query = query.Where(company => company.VerificationStatus == statusFilter);
        }

        return Ok(await query
            .OrderBy(company => company.CompanyName)
            .ThenBy(company => company.CompanyId)
            .Select(ToCompanyDto)
            .ToPagedResultAsync(new PageRequest(page, pageSize), cancellationToken));
    }

    /// <summary>
    /// For a lost or replaced phone: turns the user's two-step verification off, deletes their recovery codes and
    /// signs them out everywhere. Admins and Providers are asked to set it up again at their next sign-in.
    /// </summary>
    [HttpPost("users/{id:int}/mfa/reset")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType(typeof(ProblemDetails), StatusCodes.Status404NotFound)]
    [ProducesResponseType(typeof(ProblemDetails), StatusCodes.Status409Conflict)]
    public async Task<IActionResult> ResetUserMfa(int id, [FromServices] SecurityEvents security, CancellationToken cancellationToken)
    {
        var user = await _context.Users.SingleOrDefaultAsync(candidate => candidate.UserId == id, cancellationToken);
        if (user is null)
        {
            return NotFoundProblem("User not found.");
        }

        if (!user.TwoFactorEnabled && user.TotpSecretProtected is null)
        {
            return ConflictProblem("This user doesn't have two-step verification set up.");
        }

        UserSecurity.ClearMfa(user);
        _context.RecoveryCodes.RemoveRange(_context.RecoveryCodes.Where(code => code.UserId == id));
        await _context.SaveChangesAsync(cancellationToken);
        security.MfaResetByAdmin(CurrentUserId(), id);

        return NoContent();
    }

    /// <summary>Approves a Pending company. The body (optional notes) may be omitted.</summary>
    [HttpPost("companies/{id:int}/approve")]
    [ProducesResponseType(typeof(AdminCompanyDto), StatusCodes.Status200OK)]
    [ProducesResponseType(typeof(ValidationProblemDetails), StatusCodes.Status400BadRequest)]
    [ProducesResponseType(typeof(ProblemDetails), StatusCodes.Status404NotFound)]
    [ProducesResponseType(typeof(ProblemDetails), StatusCodes.Status409Conflict)]
    public Task<IActionResult> ApproveCompany(
        int id,
        [FromBody(EmptyBodyBehavior = EmptyBodyBehavior.Allow)] CompanyReviewRequest? request,
        CancellationToken cancellationToken) =>
        SetCompanyVerificationAsync(id, "Approved", request?.Notes, cancellationToken);

    /// <summary>Rejects a Pending company. <c>notes</c> is required and shown to the provider as AdminNotes.</summary>
    [HttpPost("companies/{id:int}/reject")]
    [ProducesResponseType(typeof(AdminCompanyDto), StatusCodes.Status200OK)]
    [ProducesResponseType(typeof(ValidationProblemDetails), StatusCodes.Status400BadRequest)]
    [ProducesResponseType(typeof(ProblemDetails), StatusCodes.Status404NotFound)]
    [ProducesResponseType(typeof(ProblemDetails), StatusCodes.Status409Conflict)]
    public Task<IActionResult> RejectCompany(
        int id,
        [FromBody(EmptyBodyBehavior = EmptyBodyBehavior.Allow)] CompanyReviewRequest? request,
        CancellationToken cancellationToken) =>
        SetCompanyVerificationAsync(id, "Rejected", request?.Notes, cancellationToken);

    /// <summary>All orders, newest first. <c>status</c>: any order status (Pending, Approved, Active, ...).</summary>
    [HttpGet("orders")]
    [ProducesResponseType(typeof(PagedResult<AdminOrderDto>), StatusCodes.Status200OK)]
    [ProducesResponseType(typeof(ValidationProblemDetails), StatusCodes.Status400BadRequest)]
    public async Task<ActionResult<PagedResult<AdminOrderDto>>> GetOrders(
        [FromQuery] string? status,
        [FromQuery] int page = 1,
        [FromQuery] int pageSize = Paging.DefaultPageSize,
        CancellationToken cancellationToken = default)
    {
        if (!TryNormalizeFilter(status, OrderStatuses.All, out var statusFilter))
        {
            return FieldProblem("status", $"Status must be one of: {string.Join(", ", OrderStatuses.All)}.");
        }

        await _booking.ExpireStaleOrdersAsync();
        var query = _context.RentalOrders.AsNoTracking();
        if (statusFilter is not null)
        {
            query = query.Where(order => order.OrderStatus == statusFilter);
        }

        return Ok(await query
            .OrderByDescending(order => order.CreatedAt)
            .ThenByDescending(order => order.OrderId)
            .Select(order => new AdminOrderDto
            {
                OrderId = order.OrderId,
                OrderReference = order.OrderReference,
                RenterUserId = order.RenterUserId,
                RenterName = order.Renter.FullName,
                RenterEmail = order.Renter.Email,
                CompanyId = order.CompanyId,
                CompanyName = order.Company.CompanyName,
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
                AgreementText = order.RentalAgreement == null ? null : order.RentalAgreement.ContractSnapshotText
            })
            .ToPagedResultAsync(new PageRequest(page, pageSize), cancellationToken));
    }

    private async Task<IActionResult> SetCompanyVerificationAsync(int companyId, string status, string? notes, CancellationToken cancellationToken)
    {
        if (status == "Rejected" && string.IsNullOrWhiteSpace(notes))
        {
            return FieldProblem("notes", "Please give a reason for rejecting the company.");
        }

        var company = await _context.Companies.FindAsync([companyId], cancellationToken);
        if (company is null)
        {
            return NotFoundProblem("Company not found.");
        }
        if (company.VerificationStatus != "Pending")
        {
            return ConflictProblem($"'{company.CompanyName}' is no longer pending review.");
        }

        company.VerificationStatus = status;
        company.VerifiedAt = status == "Approved" ? DateTime.UtcNow : null;
        company.VerifiedByAdminId = CurrentUserId();
        company.AdminNotes = NormalizeOptional(notes);
        await _context.SaveChangesAsync(cancellationToken);
        HttpContext.RequestServices.GetRequiredService<SecurityEvents>().CompanyReviewed(CurrentUserId(), companyId, status);

        var dto = await _context.Companies.AsNoTracking()
            .Where(item => item.CompanyId == companyId)
            .Select(ToCompanyDto)
            .FirstAsync(cancellationToken);
        return Ok(dto);
    }

    private static readonly Expression<Func<Company, AdminCompanyDto>> ToCompanyDto = company => new AdminCompanyDto
    {
        CompanyId = company.CompanyId,
        OwnerUserId = company.OwnerUserId,
        OwnerName = company.Owner.FullName,
        OwnerEmail = company.Owner.Email,
        CompanyName = company.CompanyName,
        RegistrationNumber = company.RegistrationNumber,
        Description = company.Description,
        BusinessPhone = company.BusinessPhone,
        BusinessEmail = company.BusinessEmail,
        City = company.City,
        PhysicalAddress = company.PhysicalAddress,
        LogoUrl = company.LogoUrl,
        VerificationStatus = company.VerificationStatus,
        AdminNotes = company.AdminNotes,
        VerifiedAt = company.VerifiedAt,
        VerifiedByAdminId = company.VerifiedByAdminId,
        CreatedAt = company.CreatedAt
    };

    private static string? NormalizeOptional(string? value) =>
        string.IsNullOrWhiteSpace(value) ? null : value.Trim();
}
