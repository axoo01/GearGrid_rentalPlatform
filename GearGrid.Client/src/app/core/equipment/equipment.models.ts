// Mirrors GearGrid.Api/DTOs/Equipment/EquipmentDtos.cs (camelCase JSON).

export interface EquipmentListItem {
  equipmentId: number;
  name: string;
  description: string;
  categoryName: string;
  companyName: string;
  city: string;
  dailyRate: number;
  securityDeposit: number;
  totalQuantity: number;
  /** Units free today (list) or for the requested period (detail with dates). */
  availableQuantity: number;
  /** Server-relative path such as `/images/equipment/x.png`; resolve with API_ORIGIN. */
  imageUrl: string | null;
}

export interface EquipmentDetail extends EquipmentListItem {
  companyTerms: string;
  specificTerms: string | null;
  status: string;
}

export interface Category {
  categoryId: number;
  categoryName: string;
}

export type EquipmentSort = 'newest' | 'price-asc' | 'price-desc' | 'name';

export const EQUIPMENT_SORTS: { value: EquipmentSort; label: string }[] = [
  { value: 'newest', label: 'Newest' },
  { value: 'price-asc', label: 'Price: low to high' },
  { value: 'price-desc', label: 'Price: high to low' },
  { value: 'name', label: 'Name (A–Z)' },
];

/** Query for GET /api/equipment. Omitted values use the API defaults (inStockOnly=true, sort=newest). */
export interface EquipmentQuery {
  keyword?: string;
  categoryId?: number;
  city?: string;
  minPrice?: number;
  maxPrice?: number;
  inStockOnly?: boolean;
  sort?: EquipmentSort;
  page?: number;
  pageSize?: number;
}

/** Rental period as calendar dates, `yyyy-MM-dd`. */
export interface DateRange {
  startDate: string;
  endDate: string;
}
