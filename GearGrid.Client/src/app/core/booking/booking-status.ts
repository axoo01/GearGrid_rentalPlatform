import { BookingOrder, OrderStatus } from './booking.models';

/**
 * The status to show right now. A Pending order whose hold deadline has passed is shown as Expired
 * immediately, even before the server's lazy expiry has run.
 */
export function effectiveStatus(order: Pick<BookingOrder, 'status' | 'expiresAt'>, now: number): OrderStatus {
  return order.status === 'Pending' && holdRemainingMs(order.expiresAt, now) === 0 ? 'Expired' : order.status;
}

/** Milliseconds left on a hold (0 once expired), or null when there is no deadline. */
export function holdRemainingMs(expiresAt: string | null | undefined, now: number): number | null {
  if (!expiresAt) {
    return null;
  }
  const deadline = Date.parse(expiresAt);
  return Number.isFinite(deadline) ? Math.max(0, deadline - now) : null;
}

/** `29:05` style countdown (minutes:seconds). */
export function formatCountdown(ms: number): string {
  const totalSeconds = Math.ceil(ms / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

export function canCancel(order: Pick<BookingOrder, 'status' | 'expiresAt'>, now: number): boolean {
  return effectiveStatus(order, now) === 'Pending';
}

/** One-line explanation of what a status means for the renter. */
export const STATUS_MESSAGES: Record<OrderStatus, string> = {
  Pending: 'Waiting for the provider to approve your request.',
  Approved: 'Approved. Collect the equipment from the provider on your start date.',
  Active: 'In use. Return the equipment to the provider by your end date.',
  Completed: 'Completed. The equipment has been returned.',
  Rejected: 'The provider declined this request.',
  Cancelled: 'You cancelled this request.',
  Expired: 'The provider did not respond within 30 minutes, so the hold was released.',
};

/** Statuses for which the provider's contact details are relevant to the renter. */
export const CONTACT_VISIBLE: ReadonlySet<OrderStatus> = new Set<OrderStatus>(['Approved', 'Active', 'Completed']);
