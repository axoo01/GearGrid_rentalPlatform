import { Component, computed, inject, signal } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { catchError, map, of, startWith, switchMap } from 'rxjs';
import { canCancel } from '../../core/booking/booking-status';
import { BookingOrder, BookingSummary, BookingTab } from '../../core/booking/booking.models';
import { BookingService } from '../../core/booking/booking.service';
import { Clock } from '../../core/clock';
import { formatDateRange } from '../../core/dates';
import { PagedResult } from '../../core/http/paged-result';
import { toApiError } from '../../core/http/problem-details';
import { ConfirmDialog } from '../../shared/confirm-dialog/confirm-dialog';
import { Pagination } from '../../shared/pagination/pagination';
import { MoneyPipe } from '../../shared/pipes/money.pipe';
import { StatusBadge } from '../../shared/status-badge/status-badge';

export const RENTALS_PAGE_SIZE = 10;

type Loaded<T> = { status: 'loading' } | { status: 'ready'; data: T } | { status: 'error'; message: string };

const TABS: { value: BookingTab; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'open', label: 'Open' },
  { value: 'past', label: 'Past' },
];

/** Renter dashboard: summary tiles, next rental, and a paged bookings list with All / Open / Past tabs. */
@Component({
  selector: 'app-rentals',
  imports: [RouterLink, MoneyPipe, Pagination, StatusBadge, ConfirmDialog],
  templateUrl: './rentals.html',
  styleUrl: './rentals.scss',
  host: {
    '(document:click)': 'closeMenuOnOutsideClick($event)',
    '(document:keydown.escape)': 'openMenuId.set(null)',
  },
})
export class Rentals {
  private readonly bookings = inject(BookingService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  protected readonly clock = inject(Clock);

  protected readonly tabs = TABS;
  protected readonly formatDateRange = formatDateRange;
  protected readonly canCancel = (order: BookingOrder) => canCancel(order, this.clock.now());

  /** `/rentals?tab=open&page=2` — tab and page live in the URL so back/forward works. */
  private readonly query = toSignal(
    this.route.queryParamMap.pipe(
      map((params) => {
        const tab = params.get('tab');
        const page = Number(params.get('page'));
        return {
          tab: (tab === 'open' || tab === 'past' ? tab : 'all') as BookingTab,
          page: Number.isInteger(page) && page > 1 ? page : 1,
        };
      }),
    ),
    { initialValue: { tab: 'all' as BookingTab, page: 1 } },
  );
  protected readonly tab = computed(() => this.query().tab);

  /** Bumped after a cancellation (or retry) to reload the list and summary. */
  private readonly reloadKey = signal(0);

  protected readonly summary = toSignal(
    toObservable(this.reloadKey).pipe(
      switchMap(() =>
        this.bookings.getSummary().pipe(
          map((data): Loaded<BookingSummary> => ({ status: 'ready', data })),
          catchError((error: unknown) => of<Loaded<BookingSummary>>({ status: 'error', message: toApiError(error).message })),
          startWith<Loaded<BookingSummary>>({ status: 'loading' }),
        ),
      ),
    ),
    { initialValue: { status: 'loading' } as Loaded<BookingSummary> },
  );

  protected readonly list = toSignal(
    toObservable(computed(() => ({ ...this.query(), key: this.reloadKey() }))).pipe(
      switchMap(({ tab, page }) =>
        this.bookings.getMine(tab, page, RENTALS_PAGE_SIZE).pipe(
          map((data): Loaded<PagedResult<BookingOrder>> => ({ status: 'ready', data })),
          catchError((error: unknown) =>
            of<Loaded<PagedResult<BookingOrder>>>({ status: 'error', message: toApiError(error).message }),
          ),
          startWith<Loaded<PagedResult<BookingOrder>>>({ status: 'loading' }),
        ),
      ),
    ),
    { initialValue: { status: 'loading' } as Loaded<PagedResult<BookingOrder>> },
  );

  protected readonly openMenuId = signal<number | null>(null);
  protected readonly pendingCancel = signal<BookingOrder | null>(null);
  protected readonly cancelling = signal(false);
  protected readonly cancelError = signal<string | null>(null);
  protected readonly notice = signal<string | null>(null);

  protected selectTab(tab: BookingTab): void {
    void this.router.navigate([], { relativeTo: this.route, queryParams: tab === 'all' ? {} : { tab } });
  }

  protected goToPage(page: number): void {
    const tab = this.tab();
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { ...(tab === 'all' ? {} : { tab }), ...(page > 1 ? { page } : {}) },
    });
  }

  protected retry(): void {
    this.reloadKey.update((key) => key + 1);
  }

  protected toggleMenu(orderId: number, event: Event): void {
    event.stopPropagation();
    this.openMenuId.update((current) => (current === orderId ? null : orderId));
  }

  protected closeMenuOnOutsideClick(event: Event): void {
    if (!(event.target as HTMLElement | null)?.closest?.('.row-menu')) {
      this.openMenuId.set(null);
    }
  }

  protected askCancel(order: BookingOrder): void {
    this.openMenuId.set(null);
    this.cancelError.set(null);
    this.pendingCancel.set(order);
  }

  protected dismissCancel(): void {
    if (!this.cancelling()) {
      this.pendingCancel.set(null);
    }
  }

  protected confirmCancel(): void {
    const order = this.pendingCancel();
    if (!order || this.cancelling()) {
      return;
    }

    this.cancelling.set(true);
    this.bookings.cancel(order.orderId).subscribe({
      next: () => {
        this.cancelling.set(false);
        this.pendingCancel.set(null);
        this.notice.set(`Booking ${order.orderReference} was cancelled.`);
        this.reloadKey.update((key) => key + 1);
      },
      error: (error: unknown) => {
        this.cancelling.set(false);
        this.cancelError.set(toApiError(error).message);
        // The order changed state on the server (e.g. approved or expired meanwhile): refresh the list.
        this.reloadKey.update((key) => key + 1);
      },
    });
  }
}
