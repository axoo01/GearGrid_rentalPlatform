using System.ComponentModel.DataAnnotations;
using Microsoft.AspNetCore.Http;

namespace GearGrid.DTOs.Provider;

public sealed class CompanyUpsertRequest
{
    [Required, MaxLength(150)]
    public string CompanyName { get; set; } = string.Empty;

    [Required, MaxLength(50)]
    public string RegistrationNumber { get; set; } = string.Empty;

    [Required, MaxLength(1000)]
    public string Description { get; set; } = string.Empty;

    [Required, MaxLength(20), Phone]
    public string BusinessPhone { get; set; } = string.Empty;

    [Required, MaxLength(150), EmailAddress]
    public string BusinessEmail { get; set; } = string.Empty;

    [Required, MaxLength(100)]
    public string City { get; set; } = string.Empty;

    [Required, MaxLength(250)]
    public string PhysicalAddress { get; set; } = string.Empty;

    [Required]
    public string DefaultTermsAndConditions { get; set; } = string.Empty;
}

public sealed class CompanyDto
{
    public int CompanyId { get; set; }
    public string CompanyName { get; set; } = string.Empty;
    public string RegistrationNumber { get; set; } = string.Empty;
    public string Description { get; set; } = string.Empty;
    public string BusinessPhone { get; set; } = string.Empty;
    public string BusinessEmail { get; set; } = string.Empty;
    public string City { get; set; } = string.Empty;
    public string PhysicalAddress { get; set; } = string.Empty;
    public string? LogoUrl { get; set; }
    public string DefaultTermsAndConditions { get; set; } = string.Empty;
    public string VerificationStatus { get; set; } = string.Empty;
    public string? AdminNotes { get; set; }
    public DateTime? VerifiedAt { get; set; }
    public DateTime CreatedAt { get; set; }
}

public sealed class EquipmentUpsertRequest
{
    [Range(1, int.MaxValue)]
    public int CategoryId { get; set; }

    [Required, MaxLength(150)]
    public string Name { get; set; } = string.Empty;

    [Required, MaxLength(100)]
    public string SerialOrAssetCode { get; set; } = string.Empty;

    [Required, MaxLength(1000)]
    public string Description { get; set; } = string.Empty;

    [Range(typeof(decimal), "0.01", "100000000")]
    public decimal DailyRate { get; set; }

    [Range(typeof(decimal), "0", "100000000")]
    public decimal SecurityDeposit { get; set; }

    [Range(1, 100000)]
    public int TotalQuantity { get; set; } = 1;

    /// <summary>
    /// Update only: Available or Maintenance. "Rented" (as returned by GET) is accepted and means Available.
    /// Ignored on create, where new items start as Available.
    /// </summary>
    public string? Status { get; set; }
    public string? SpecificTerms { get; set; }
    public IFormFile? Image { get; set; }
}

public sealed class ProviderEquipmentDto
{
    public int EquipmentId { get; set; }
    public int CategoryId { get; set; }
    public string CategoryName { get; set; } = string.Empty;
    public string Name { get; set; } = string.Empty;
    public string SerialOrAssetCode { get; set; } = string.Empty;
    public string Description { get; set; } = string.Empty;
    public decimal DailyRate { get; set; }
    public decimal SecurityDeposit { get; set; }
    public int TotalQuantity { get; set; }

    /// <summary>Units not reserved by Pending, Approved or Active orders today.</summary>
    public int AvailableQuantity { get; set; }

    /// <summary>Available, Maintenance, or Rented (Available but every unit is reserved today).</summary>
    public string Status { get; set; } = string.Empty;
    public string? SpecificTerms { get; set; }
    public string? ImageUrl { get; set; }
}

public sealed class ProviderOrderDto
{
    public int OrderId { get; set; }
    public string OrderReference { get; set; } = string.Empty;
    public int RenterUserId { get; set; }
    public string RenterName { get; set; } = string.Empty;
    public string RenterEmail { get; set; } = string.Empty;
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

public sealed class ProviderOrderActionRequest
{
    [MaxLength(1000)]
    public string? Notes { get; set; }
}
