import { Component, computed, input } from '@angular/core';
import { BookingOrder } from '../../core/booking/booking.models';
import { formatDateRange, formatTimestamp } from '../../core/dates';
import { MoneyPipe } from '../pipes/money.pipe';

/**
 * A one-page, printer-friendly receipt for a booking. The page that hosts it keeps it hidden on screen
 * and shows only this when the user chooses "Print receipt".
 */
@Component({
  selector: 'app-print-receipt',
  imports: [MoneyPipe],
  templateUrl: './print-receipt.html',
  styleUrl: './print-receipt.scss',
  host: { 'aria-hidden': 'true' },
})
export class PrintReceipt {
  readonly order = input.required<BookingOrder>();
  /** Status as shown now (a Pending order may already have expired). */
  readonly status = input.required<string>();
  /** Provider address and contact details are only printed once the booking is approved. */
  readonly showContact = input(false);
  /** UTC timestamp of when the receipt was printed. */
  readonly printedAt = input.required<string>();

  protected readonly formatDateRange = formatDateRange;
  protected readonly formatTimestamp = formatTimestamp;

  /** Rate per unit per day, derived from the order (amount = rate × days × units). */
  protected readonly dailyRate = computed(() => {
    const { totalAmount, totalDays, quantity } = this.order();
    return totalDays > 0 && quantity > 0 ? totalAmount / (totalDays * quantity) : null;
  });
}
