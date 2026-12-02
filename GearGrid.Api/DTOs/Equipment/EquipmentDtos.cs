namespace GearGrid.DTOs.Equipment;

public class EquipmentListItemDto
{
    public int EquipmentId { get; set; }
    public string Name { get; set; } = string.Empty;
    public string Description { get; set; } = string.Empty;
    public string CategoryName { get; set; } = string.Empty;
    public string CompanyName { get; set; } = string.Empty;
    public string City { get; set; } = string.Empty;
    public decimal DailyRate { get; set; }
    public decimal SecurityDeposit { get; set; }
    public int TotalQuantity { get; set; }
    public int AvailableQuantity { get; set; }
    public string? ImageUrl { get; set; }
}

public sealed class EquipmentDetailDto : EquipmentListItemDto
{
    public string CompanyTerms { get; set; } = string.Empty;
    public string? SpecificTerms { get; set; }
    public string Status { get; set; } = string.Empty;
}

public sealed class CategoryDto
{
    public int CategoryId { get; set; }
    public string CategoryName { get; set; } = string.Empty;
}

public sealed class EquipmentListResponse
{
    public IReadOnlyList<EquipmentListItemDto> Items { get; set; } = Array.Empty<EquipmentListItemDto>();
    public int TotalResults { get; set; }
    public int Page { get; set; }
    public int PageSize { get; set; }
    public int TotalPages { get; set; }
}
