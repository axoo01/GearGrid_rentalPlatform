import { EquipmentDetail, EquipmentListItem } from '../core/equipment/equipment.models';
import { PagedResult } from '../core/http/paged-result';

export function listItem(overrides: Partial<EquipmentListItem> = {}): EquipmentListItem {
  return {
    equipmentId: 15,
    name: 'JBL PRX815 powered speaker',
    description: '15-inch two-way powered PA speaker.',
    categoryName: 'Audio & Lighting',
    companyName: 'Kigali Sound Co',
    city: 'Kigali',
    dailyRate: 45000,
    securityDeposit: 100000,
    totalQuantity: 4,
    availableQuantity: 4,
    imageUrl: null,
    ...overrides,
  };
}

export function detail(overrides: Partial<EquipmentDetail> = {}): EquipmentDetail {
  return {
    ...listItem(),
    companyTerms: '1. Return clean.\n2. Late returns are charged.',
    specificTerms: 'Keep covered outdoors.',
    status: 'Available',
    ...overrides,
  };
}

export function page<T>(items: T[], overrides: Partial<PagedResult<T>> = {}): PagedResult<T> {
  return { items, page: 1, pageSize: 12, totalCount: items.length, totalPages: items.length ? 1 : 0, ...overrides };
}

/** Real-time wait (for debounced streams in zoneless tests). */
export const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
