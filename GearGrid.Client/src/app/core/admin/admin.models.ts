import { OrderStatus } from '../booking/booking.models';
import { UserRole } from '../auth/auth.models';
import { VerificationStatus } from '../provider/provider.models';

/** Mirrors GearGrid.Api/DTOs/Admin/AdminDtos.cs (camelCase JSON). */

/** GET /api/admin/stats */
export interface AdminStats {
  userCount: number;
  companyCount: number;
  equipmentCount: number;
  orderCount: number;
}

/** GET /api/admin/categories (array, ordered by name). */
export interface AdminCategory {
  categoryId: number;
  categoryName: string;
  description: string | null;
  /** Equipment assigned to this category; deleting returns 409 while it is above 0. */
  equipmentCount: number;
}

/** POST/PUT /api/admin/categories body. categoryName ≤ 100, description ≤ 500. */
export interface CategoryRequest {
  categoryName: string;
  description?: string | null;
}

/** GET /api/admin/users (PagedResult, ordered by name). */
export interface AdminUser {
  userId: number;
  fullName: string;
  email: string;
  phoneNumber: string;
  nationalIdOrPassport: string | null;
  role: UserRole;
  /** UTC timestamp ending in Z. */
  createdAt: string;
  /** Two-step verification (authenticator app) is on. */
  twoFactorEnabled: boolean;
}

/** GET /api/admin/companies (PagedResult, ordered by name); also returned by approve/reject. */
export interface AdminCompany {
  companyId: number;
  ownerUserId: number;
  ownerName: string;
  ownerEmail: string;
  companyName: string;
  registrationNumber: string;
  description: string;
  businessPhone: string;
  businessEmail: string;
  city: string;
  physicalAddress: string;
  logoUrl: string | null;
  verificationStatus: VerificationStatus;
  /** The rejection reason (or optional approval note), shown to the provider. */
  adminNotes: string | null;
  verifiedAt: string | null;
  verifiedByAdminId: number | null;
  createdAt: string;
}

/** GET /api/admin/orders (PagedResult, newest first). */
export interface AdminOrder {
  orderId: number;
  orderReference: string;
  renterUserId: number;
  renterName: string;
  renterEmail: string;
  companyId: number;
  companyName: string;
  equipmentId: number;
  equipmentName: string;
  quantity: number;
  /** Calendar dates (no time zone). */
  startDate: string;
  endDate: string;
  totalDays: number;
  totalAmount: number;
  status: OrderStatus;
  expiresAt: string | null;
  providerNotes: string | null;
  createdAt: string;
  agreementText: string | null;
}

export const USER_ROLES: readonly UserRole[] = ['Renter', 'Provider', 'Admin'];
export const COMPANY_STATUSES: readonly VerificationStatus[] = ['Pending', 'Approved', 'Rejected'];
export const ORDER_STATUSES: readonly OrderStatus[] = [
  'Pending',
  'Approved',
  'Active',
  'Completed',
  'Rejected',
  'Cancelled',
  'Expired',
];

export interface AdminUserQuery {
  role?: UserRole | null;
  search?: string | null;
  page?: number;
  pageSize?: number;
}
