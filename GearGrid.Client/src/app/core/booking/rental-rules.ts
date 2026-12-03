import { inclusiveDays, isDateOnly } from '../dates';

/** Matches BookingService.MaxRentalDays on the API. */
export const MAX_RENTAL_DAYS = 90;

/** Client-side mirror of the API's BookingService.ValidateRequest, so most mistakes never hit the API. */
export function validateRange(startDate: string, endDate: string, today: string): string | null {
  if (!isDateOnly(startDate) || !isDateOnly(endDate)) {
    return 'Choose both a start and an end date.';
  }
  if (startDate < today) {
    return "The start date can't be in the past.";
  }
  if (endDate < startDate) {
    return 'The end date must be on or after the start date.';
  }
  if (inclusiveDays(startDate, endDate) > MAX_RENTAL_DAYS) {
    return `Rentals can be booked for at most ${MAX_RENTAL_DAYS} days.`;
  }
  return null;
}
