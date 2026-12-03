using System.ComponentModel.DataAnnotations;

namespace GearGrid.DTOs.Bookings;

public sealed class QuoteRequest
{
    [Range(1, int.MaxValue)]
    public int EquipmentId { get; set; }

    /// <summary>Calendar date (time ignored); rental days are inclusive of start and end.</summary>
    [Required]
    public DateTime? StartDate { get; set; }

    [Required]
    public DateTime? EndDate { get; set; }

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
    public string CategoryName { get; set; } = string.Empty;
    public string CompanyName { get; set; } = string.Empty;
    public string CompanyCity { get; set; } = string.Empty;
    public string CompanyPhysicalAddress { get; set; } = string.Empty;
    public string CompanyPhone { get; set; } = string.Empty;
    public string CompanyEmail { get; set; } = string.Empty;
    public int Quantity { get; set; }
    public DateTime StartDate { get; set; }
    public DateTime EndDate { get; set; }
    public int TotalDays { get; set; }

    /// <summary>Rental amount (daily rate × days × quantity). The refundable deposit is not included.</summary>
    public decimal TotalAmount { get; set; }
    public string Status { get; set; } = string.Empty;

    /// <summary>UTC deadline for a Pending order; after it the hold is released and the order expires.</summary>
    public DateTime? ExpiresAt { get; set; }
    public string? ProviderNotes { get; set; }
    public DateTime CreatedAt { get; set; }
    public string? AgreementText { get; set; }
    public bool? RenterAccepted { get; set; }
    public DateTime? AcceptedAt { get; set; }
}

/// <summary>Totals across all of the renter's orders, for dashboard stat tiles.</summary>
public sealed class BookingSummaryDto
{
    /// <summary>Pending orders waiting for the provider.</summary>
    public int AwaitingProvider { get; set; }

    /// <summary>Approved and Active orders.</summary>
    public int UpcomingAndActive { get; set; }

    public int TotalBookings { get; set; }

    /// <summary>Sum of rental amounts for Approved, Active and Completed orders.</summary>
    public decimal ConfirmedSpend { get; set; }

    /// <summary>The Active order, or the soonest Approved order that hasn't ended; null when none.</summary>
    public BookingOrderDto? NextUp { get; set; }
}
