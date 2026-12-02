using System.Security.Claims;
using GearGrid.Data;
using GearGrid.DTOs.Admin;
using GearGrid.Models;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace GearGrid.Controllers;

[ApiController]
[Route("api/[controller]")]
[Authorize(AuthenticationSchemes = JwtBearerDefaults.AuthenticationScheme, Roles = "Admin")]
public sealed class AdminController : ControllerBase
{
    private readonly ApplicationDbContext _context;

    public AdminController(ApplicationDbContext context)
    {
        _context = context;
    }

    [HttpGet("stats")]
    public async Task<ActionResult<AdminStatsDto>> GetStats(CancellationToken cancellationToken) =>
        Ok(new AdminStatsDto
        {
            UserCount = await _context.Users.CountAsync(cancellationToken),
            CompanyCount = await _context.Companies.CountAsync(cancellationToken),
            EquipmentCount = await _context.Equipment.CountAsync(cancellationToken),
            OrderCount = await _context.RentalOrders.CountAsync(cancellationToken)
        });

    [HttpGet("categories")]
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
    public async Task<ActionResult<AdminCategoryDto>> CreateCategory(CategoryRequest request, CancellationToken cancellationToken)
    {
        var name = request.CategoryName.Trim();
        if (await _context.Categories.AnyAsync(category => category.CategoryName == name, cancellationToken))
        {
            return Conflict(new { message = "A category with this name already exists." });
        }

        var category = new Category
        {
            CategoryName = name,
            Description = NormalizeDescription(request.Description)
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
    public async Task<ActionResult<AdminCategoryDto>> UpdateCategory(int id, CategoryRequest request, CancellationToken cancellationToken)
    {
        var category = await _context.Categories.FindAsync([id], cancellationToken);
        if (category is null)
        {
            return NotFound();
        }

        var name = request.CategoryName.Trim();
        if (await _context.Categories.AnyAsync(item => item.CategoryId != id && item.CategoryName == name, cancellationToken))
        {
            return Conflict(new { message = "A category with this name already exists." });
        }

        category.CategoryName = name;
        category.Description = NormalizeDescription(request.Description);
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
    public async Task<IActionResult> DeleteCategory(int id, CancellationToken cancellationToken)
    {
        var category = await _context.Categories.FindAsync([id], cancellationToken);
        if (category is null)
        {
            return NotFound();
        }

        _context.Categories.Remove(category);
        try
        {
            await _context.SaveChangesAsync(cancellationToken);
        }
        catch (DbUpdateException)
        {
            return BadRequest(new { message = "This category can't be deleted because equipment is assigned to it." });
        }

        return NoContent();
    }

    [HttpGet("users")]
    public async Task<ActionResult<IReadOnlyList<AdminUserDto>>> GetUsers(CancellationToken cancellationToken)
    {
        var users = await _context.Users.AsNoTracking()
            .OrderBy(user => user.FullName)
            .Select(user => new AdminUserDto
            {
                UserId = user.UserId,
                FullName = user.FullName,
                Email = user.Email,
                PhoneNumber = user.PhoneNumber,
                NationalIdOrPassport = user.NationalIdOrPassport,
                Role = user.Role,
                CreatedAt = user.CreatedAt
            })
            .ToListAsync(cancellationToken);
        return Ok(users);
    }

    [HttpGet("companies")]
    public async Task<ActionResult<IReadOnlyList<AdminCompanyDto>>> GetCompanies(CancellationToken cancellationToken)
    {
        var companies = await _context.Companies.AsNoTracking()
            .OrderBy(company => company.CompanyName)
            .Select(company => new AdminCompanyDto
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
            })
            .ToListAsync(cancellationToken);
        return Ok(companies);
    }

    [HttpPost("companies/{id:int}/approve")]
    public Task<IActionResult> ApproveCompany(int id, CancellationToken cancellationToken) =>
        SetCompanyVerificationAsync(id, "Approved", cancellationToken);

    [HttpPost("companies/{id:int}/reject")]
    public Task<IActionResult> RejectCompany(int id, CancellationToken cancellationToken) =>
        SetCompanyVerificationAsync(id, "Rejected", cancellationToken);

    [HttpGet("orders")]
    public async Task<ActionResult<IReadOnlyList<AdminOrderDto>>> GetOrders(CancellationToken cancellationToken)
    {
        var orders = await _context.RentalOrders.AsNoTracking()
            .OrderByDescending(order => order.CreatedAt)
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
            .ToListAsync(cancellationToken);
        return Ok(orders);
    }

    private async Task<IActionResult> SetCompanyVerificationAsync(int companyId, string status, CancellationToken cancellationToken)
    {
        var company = await _context.Companies.FindAsync([companyId], cancellationToken);
        if (company is null)
        {
            return NotFound();
        }
        if (company.VerificationStatus != "Pending")
        {
            return Conflict(new { message = $"'{company.CompanyName}' is no longer pending review." });
        }

        company.VerificationStatus = status;
        company.VerifiedAt = status == "Approved" ? DateTime.UtcNow : null;
        var adminIdClaim = User.FindFirstValue(ClaimTypes.NameIdentifier);
        if (!int.TryParse(adminIdClaim, out var adminId))
        {
            return Unauthorized();
        }
        company.VerifiedByAdminId = adminId;
        await _context.SaveChangesAsync(cancellationToken);
        return Ok(new { company.CompanyId, company.CompanyName, company.VerificationStatus, company.VerifiedAt });
    }

    private static string? NormalizeDescription(string? description) =>
        string.IsNullOrWhiteSpace(description) ? null : description.Trim();
}
