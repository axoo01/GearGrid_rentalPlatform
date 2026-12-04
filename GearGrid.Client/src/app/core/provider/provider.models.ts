// Mirrors GearGrid.Api/DTOs/Provider/ProviderDtos.cs (camelCase JSON).
import { OrderStatus } from '../booking/booking.models';

export type VerificationStatus = 'Pending' | 'Approved' | 'Rejected';

/** Stored: Available | Maintenance. `Rented` is derived (Available, but no units free today). */
export type EquipmentStatus = 'Available' | 'Maintenance' | 'Rented';

/** `pending` = incoming requests; `history` = Approved, Active, Completed, Rejected, Cancelled, Expired. */
export type ProviderOrderTab = 'pending' | 'history';

/** POST /api/provider/company (creates or updates). */
export interface CompanyUpsertRequest {
  companyName: string;
  registrationNumber: string;
  description: string;
  businessPhone: string;
  businessEmail: string;
  city: string;
  physicalAddress: string;
  defaultTermsAndConditions: string;
}

export interface Company extends CompanyUpsertRequest {
  companyId: number;
  logoUrl: string | null;
  verificationStatus: VerificationStatus;
  /** Admin's reason when Rejected (kept after resubmission so the reviewer sees history). */
  adminNotes: string | null;
  /** UTC */
  verifiedAt: string | null;
  /** UTC */
  createdAt: string;
}

export interface ProviderEquipment {
  equipmentId: number;
  categoryId: number;
  categoryName: string;
  name: string;
  serialOrAssetCode: string;
  description: string;
  dailyRate: number;
  securityDeposit: number;
  totalQuantity: number;
  /** Units not reserved today. */
  availableQuantity: number;
  status: EquipmentStatus;
  specificTerms: string | null;
  imageUrl: string | null;
}

/**
 * Sent as multipart/form-data. `status` is used on update only (Available | Maintenance; "Rented"
 * means Available). `image` (jpg/jpeg/png/webp, max 2 MB) is optional and replaces the current image.
 */
export interface EquipmentUpsert {
  categoryId: number;
  name: string;
  serialOrAssetCode: string;
  description: string;
  dailyRate: number;
  securityDeposit: number;
  totalQuantity: number;
  status?: EquipmentStatus;
  specificTerms?: string | null;
  image?: File | null;
}

export interface ProviderOrder {
  orderId: number;
  orderReference: string;
  renterUserId: number;
  renterName: string;
  renterEmail: string;
  equipmentId: number;
  equipmentName: string;
  quantity: number;
  /** Calendar dates (`yyyy-MM-ddT00:00:00`, no time zone). */
  startDate: string;
  endDate: string;
  totalDays: number;
  totalAmount: number;
  status: OrderStatus;
  /** UTC hold deadline for Pending orders. */
  expiresAt: string | null;
  providerNotes: string | null;
  /** UTC */
  createdAt: string;
  agreementText: string | null;
}

/** Mirrors ProviderController.AllowedImageExtensions / MaxImageBytes. */
export const IMAGE_EXTENSIONS = ['.jpg', '.jpeg', '.png', '.webp'];
export const MAX_IMAGE_BYTES = 2 * 1024 * 1024;
