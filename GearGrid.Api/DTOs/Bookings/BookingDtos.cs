using System.ComponentModel.DataAnnotations;

namespace GearGrid.DTOs.Bookings;

public sealed class QuoteRequest
{
    [Range(1, int.MaxValue)]
    public int EquipmentId { get; set; }

    [Required]
    public DateTime StartDate { get; set; }

    [Required]
    public DateTime EndDate { get; set; }

    [Range(1, 10000)]
    public int Quantity { get; set; }
}

public sealed class QuoteResponse
{
    public decimal DailyRate { get; set; }
    public int Days { get; set; }
    public decimal Subtotal { get; set; }
    public decimal Deposit { get; set; }
    public decimal Total { get; set; }
    public string AgreementText { get; set; } = string.Empty;
    public string SnapshotToken { get; set; } = string.Empty;
}

public sealed class CreateBookingRequest
{
    [Required]
    public string SnapshotToken { get; set; } = string.Empty;

    public bool AcceptTerms { get; set; }
}

public sealed class BookingOrderDto
{
    public int OrderId { get; set; }
    public string OrderReference { get; set; } = string.Empty;
    public int EquipmentId { get; set; }
    public string EquipmentName { get; set; } = string.Empty;
    public string? EquipmentImageUrl { get; set; }
    public string CompanyName { get; set; } = string.Empty;
    public int Quantity { get; set; }
    public DateTime StartDate { get; set; }
    public DateTime EndDate { get; set; }
    public int TotalDays { get; set; }
    public decimal TotalAmount { get; set; }
    public string Status { get; set; } = string.Empty;
    public DateTime? ExpiresAt { get; set; }
    public string? AgreementText { get; set; }
    public bool? RenterAccepted { get; set; }
    public DateTime? AcceptedAt { get; set; }
}
