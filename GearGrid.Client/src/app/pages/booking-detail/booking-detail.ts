import { ChangeDetectorRef, Component, ElementRef, computed, inject, input, signal } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { catchError, map, of, startWith, switchMap } from 'rxjs';
import { CONTACT_VISIBLE, STATUS_MESSAGES, canCancel, effectiveStatus } from '../../core/booking/booking-status';
import { BookingOrder } from '../../core/booking/booking.models';
import { BookingService } from '../../core/booking/booking.service';
import { Clock } from '../../core/clock';
import { formatDateRange, formatTimestamp } from '../../core/dates';
import { toApiError } from '../../core/http/problem-details';
import { ConfirmDialog } from '../../shared/confirm-dialog/confirm-dialog';
import { MoneyPipe } from '../../shared/pipes/money.pipe';
import { PrintReceipt } from '../../shared/print-receipt/print-receipt';
import { Receipt } from '../../shared/receipt/receipt';
import { StatusBadge } from '../../shared/status-badge/status-badge';

type Loaded = { status: 'loading' } | { status: 'ready'; order: BookingOrder } | { status: 'error'; code: number; message: string };

@Component({
  selector: 'app-booking-detail',
  imports: [RouterLink, MoneyPipe, Receipt, PrintReceipt, StatusBadge, ConfirmDialog],
  templateUrl: './booking-detail.html',
  styleUrl: './booking-detail.scss',
})
export class BookingDetail {
  private readonly bookings = inject(BookingService);
  private readonly clock = inject(Clock);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly changeDetector = inject(ChangeDetectorRef);

  /** Route parameter `:id`. */
  readonly id = input.required<string>();

  protected readonly formatDateRange = formatDateRange;
  protected readonly formatTimestamp = formatTimestamp;

  private readonly reloadKey = signal(0);

  protected readonly state = toSignal(
    toObservable(computed(() => ({ id: this.id(), key: this.reloadKey() }))).pipe(
      switchMap(({ id }) => {
        if (!/^\d+$/.test(id)) {
          return of<Loaded>({ status: 'error', code: 404, message: 'Booking not found.' });
        }
        return this.bookings.getById(Number(id)).pipe(
          map((order): Loaded => ({ status: 'ready', order })),
          catchError((error: unknown) => {
            const apiError = toApiError(error);
            return of<Loaded>({ status: 'error', code: apiError.status, message: apiError.message });
          }),
          startWith<Loaded>({ status: 'loading' }),
        );
      }),
    ),
    { initialValue: { status: 'loading' } as Loaded },
  );

  private readonly order = computed(() => {
    const state = this.state();
    return state.status === 'ready' ? state.order : null;
  });

  /** Status shown now (a Pending order flips to Expired the moment its hold runs out). */
  protected readonly status = computed(() => {
    const order = this.order();
    return order ? effectiveStatus(order, this.clock.now()) : null;
  });

  protected readonly statusMessage = computed(() => {
    const status = this.status();
    return status ? STATUS_MESSAGES[status] : '';
  });

  protected readonly showContact = computed(() => {
    const status = this.status();
    return status !== null && CONTACT_VISIBLE.has(status);
  });

  protected readonly cancellable = computed(() => {
    const order = this.order();
    return order !== null && canCancel(order, this.clock.now());
  });

  protected readonly confirmOpen = signal(false);
  protected readonly cancelling = signal(false);
  protected readonly cancelError = signal<string | null>(null);
  protected readonly notice = signal<string | null>(null);

  protected askCancel(): void {
    this.cancelError.set(null);
    this.confirmOpen.set(true);
  }

  protected dismissCancel(): void {
    if (!this.cancelling()) {
      this.confirmOpen.set(false);
    }
  }

  protected confirmCancel(): void {
    const order = this.order();
    if (!order || this.cancelling()) {
      return;
    }

    this.cancelling.set(true);
    this.bookings.cancel(order.orderId).subscribe({
      next: () => {
        this.cancelling.set(false);
        this.confirmOpen.set(false);
        this.notice.set('Your booking request was cancelled.');
        this.reloadKey.update((key) => key + 1);
      },
      error: (error: unknown) => {
        this.cancelling.set(false);
        this.cancelError.set(toApiError(error).message);
        this.reloadKey.update((key) => key + 1);
      },
    });
  }

  protected retry(): void {
    this.reloadKey.update((key) => key + 1);
  }

  /** When the printed receipt was produced; refreshed each time it is printed. */
  protected readonly printedAt = signal(new Date(this.clock.now()).toISOString());

  /**
   * Prints either the one-page receipt or the full page with the agreement. The mode is set on the host
   * synchronously, so the print styles apply before the browser takes its snapshot, and cleared afterwards.
   */
  protected print(mode: 'receipt' | 'agreement' = 'agreement'): void {
    const host = this.host.nativeElement;
    if (mode === 'receipt') {
      this.printedAt.set(new Date(this.clock.now()).toISOString());
      this.changeDetector.detectChanges();
    }
    host.dataset['print'] = mode;
    window.addEventListener('afterprint', () => delete host.dataset['print'], { once: true });
    window.print();
  }
}
