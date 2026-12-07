using System.ComponentModel.DataAnnotations;

namespace GearGrid.DTOs.Admin;

public sealed class AdminStatsDto
{
    public int UserCount { get; set; }
    public int CompanyCount { get; set; }
    public int EquipmentCount { get; set; }
    public int OrderCount { get; set; }
}

public sealed class CategoryRequest
{
    [Required, MaxLength(100)]
    public string CategoryName { get; set; } = string.Empty;

    [MaxLength(500)]
    public string? Description { get; set; }
}

/// <summary>Body for company approve (notes optional) and reject (notes required, shown to the provider).</summary>
public sealed class CompanyReviewRequest
{
    [MaxLength(1000)]
    public string? Notes { get; set; }
}

public sealed class AdminCategoryDto
{
    public int CategoryId { get; set; }
    public string CategoryName { get; set; } = string.Empty;
    public string? Description { get; set; }
    public int EquipmentCount { get; set; }
}

public sealed class AdminUserDto
{
    public int UserId { get; set; }
    public string FullName { get; set; } = string.Empty;
    public string Email { get; set; } = string.Empty;
    public string PhoneNumber { get; set; } = string.Empty;
    public string? NationalIdOrPassport { get; set; }
    public string Role { get; set; } = string.Empty;
    public DateTime CreatedAt { get; set; }
    public bool TwoFactorEnabled { get; set; }
}

public sealed class AdminCompanyDto
{
    public int CompanyId { get; set; }
    public int OwnerUserId { get; set; }
    public string OwnerName { get; set; } = string.Empty;
    public string OwnerEmail { get; set; } = string.Empty;
    public string CompanyName { get; set; } = string.Empty;
    public string RegistrationNumber { get; set; } = string.Empty;
    public string Description { get; set; } = string.Empty;
    public string BusinessPhone { get; set; } = string.Empty;
    public string BusinessEmail { get; set; } = string.Empty;
    public string City { get; set; } = string.Empty;
    public string PhysicalAddress { get; set; } = string.Empty;
    public string? LogoUrl { get; set; }
    public string VerificationStatus { get; set; } = string.Empty;
    public string? AdminNotes { get; set; }
    public DateTime? VerifiedAt { get; set; }
    public int? VerifiedByAdminId { get; set; }
    public DateTime CreatedAt { get; set; }
}

public sealed class AdminOrderDto
{
    public int OrderId { get; set; }
    public string OrderReference { get; set; } = string.Empty;
    public int RenterUserId { get; set; }
    public string RenterName { get; set; } = string.Empty;
    public string RenterEmail { get; set; } = string.Empty;
    public int CompanyId { get; set; }
    public string CompanyName { get; set; } = string.Empty;
    public int EquipmentId { get; set; }
    public string EquipmentName { get; set; } = string.Empty;
    public int Quantity { get; set; }
    public DateTime StartDate { get; set; }
    public DateTime EndDate { get; set; }
    public int TotalDays { get; set; }
    public decimal TotalAmount { get; set; }
    public string Status { get; set; } = string.Empty;
    public DateTime? ExpiresAt { get; set; }
    public string? ProviderNotes { get; set; }
    public DateTime CreatedAt { get; set; }
    public string? AgreementText { get; set; }
}
