// Mirrors GearGrid.Api/DTOs/Bookings/BookingDtos.cs (camelCase JSON).

export type OrderStatus = 'Pending' | 'Approved' | 'Active' | 'Completed' | 'Rejected' | 'Cancelled' | 'Expired';

/** `open` = Pending, Approved, Active; `past` = Completed, Rejected, Cancelled, Expired. */
export type BookingTab = 'all' | 'open' | 'past';

export interface QuoteRequest {
  equipmentId: number;
  /** `yyyy-MM-dd` calendar dates; rental days include both ends. */
  startDate: string;
  endDate: string;
  quantity: number;
}

export interface QuoteResponse {
  dailyRate: number;
  days: number;
  /** dailyRate × days × quantity */
  subtotal: number;
  /** securityDeposit × quantity (refundable) */
  deposit: number;
  /** subtotal + deposit */
  total: number;
  agreementText: string;
  /** Signed snapshot of this quote; valid for 30 minutes. Send it to POST /api/bookings. */
  snapshotToken: string;
}

/**
 * POST /api/bookings. The API has no notes field on bookings, so none is sent (anything extra
 * would be silently dropped by the server).
 */
export interface CreateBookingRequest {
  snapshotToken: string;
  acceptTerms: boolean;
}

export interface BookingOrder {
  orderId: number;
  orderReference: string;
  equipmentId: number;
  equipmentName: string;
  equipmentImageUrl: string | null;
  categoryName: string;
  companyName: string;
  companyCity: string;
  companyPhysicalAddress: string;
  companyPhone: string;
  companyEmail: string;
  quantity: number;
  /** Calendar date sent as `yyyy-MM-ddT00:00:00` (no time zone). */
  startDate: string;
  endDate: string;
  totalDays: number;
  /** Rental amount only; the refundable deposit is not included (it is in the agreement text). */
  totalAmount: number;
  status: OrderStatus;
  /** UTC deadline for a Pending order's 30-minute hold. */
  expiresAt: string | null;
  providerNotes: string | null;
  /** UTC */
  createdAt: string;
  agreementText: string | null;
  renterAccepted: boolean | null;
  /** UTC */
  acceptedAt: string | null;
}

export interface BookingSummary {
  awaitingProvider: number;
  upcomingAndActive: number;
  totalBookings: number;
  /** Rental amounts of Approved, Active and Completed orders. */
  confirmedSpend: number;
  nextUp: BookingOrder | null;
}
