import { Component, OnInit, computed, inject, input, signal } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { catchError, debounceTime, map, of, startWith, switchMap } from 'rxjs';
import { validateRange } from '../../core/booking/rental-rules';
import { QuoteRequest, QuoteResponse } from '../../core/booking/booking.models';
import { BookingService } from '../../core/booking/booking.service';
import { formatDateRange, isDateOnly, todayDateOnly } from '../../core/dates';
import { EquipmentDetail } from '../../core/equipment/equipment.models';
import { EquipmentService } from '../../core/equipment/equipment.service';
import { toApiError } from '../../core/http/problem-details';
import { MoneyPipe } from '../../shared/pipes/money.pipe';
import { Receipt } from '../../shared/receipt/receipt';

export const QUOTE_DEBOUNCE_MS = 400;
/** Matches the API's snapshot token lifetime. */
const QUOTE_LIFETIME_MS = 30 * 60 * 1000;

type Loaded<T> = { status: 'loading' } | { status: 'ready'; data: T } | { status: 'error'; code: number; message: string };

type QuoteState =
  | { status: 'idle' }
  | { status: 'invalid'; message: string }
  | { status: 'loading' }
  | { status: 'ready'; quote: QuoteResponse; request: QuoteRequest; quotedAt: number }
  | { status: 'error'; message: string };

/**
 * Two-step renter booking: (1) choose dates and quantity, priced live by POST /api/bookings/quote;
 * (2) read and accept the agreement, then POST /api/bookings with the quote's snapshot token.
 */
@Component({
  selector: 'app-booking-flow',
  imports: [ReactiveFormsModule, RouterLink, MoneyPipe, Receipt],
  templateUrl: './booking-flow.html',
  styleUrl: './booking-flow.scss',
})
export class BookingFlow implements OnInit {
  private readonly bookings = inject(BookingService);
  private readonly equipmentService = inject(EquipmentService);
  private readonly router = inject(Router);

  /** Route param and optional query params from the details page. */
  readonly id = input.required<string>();
  readonly start = input<string>();
  readonly end = input<string>();
  readonly qty = input<string>();

  protected readonly today = todayDateOnly();
  protected readonly step = signal<1 | 2>(1);
  protected readonly submitting = signal(false);
  protected readonly submitError = signal<{ message: string; requote: boolean } | null>(null);
  private readonly requoteKey = signal(0);

  private readonly equipmentId = computed(() => (/^\d+$/.test(this.id()) ? Number(this.id()) : null));

  protected readonly equipment = toSignal(
    toObservable(this.equipmentId).pipe(
      switchMap((id) =>
        id === null
          ? of<Loaded<EquipmentDetail>>({ status: 'error', code: 404, message: 'This equipment could not be found.' })
          : this.equipmentService.getById(id).pipe(
                map((data): Loaded<EquipmentDetail> => ({ status: 'ready', data })),
                catchError((error: unknown) => {
                  const apiError = toApiError(error);
                  return of<Loaded<EquipmentDetail>>({ status: 'error', code: apiError.status, message: apiError.message });
                }),
                startWith<Loaded<EquipmentDetail>>({ status: 'loading' }),
              ),
      ),
    ),
    { initialValue: { status: 'loading' } as Loaded<EquipmentDetail> },
  );

  protected readonly item = computed(() => {
    const equipment = this.equipment();
    return equipment.status === 'ready' ? equipment.data : null;
  });

  protected readonly form = inject(NonNullableFormBuilder).group({
    startDate: [''],
    endDate: [''],
    quantity: [1],
  });

  protected readonly acceptTerms = inject(NonNullableFormBuilder).control(false);
  protected readonly accepted = toSignal(this.acceptTerms.valueChanges, { initialValue: false });

  private readonly formValue = toSignal(this.form.valueChanges.pipe(map(() => this.form.getRawValue())), {
    initialValue: this.form.getRawValue(),
  });

  /** Live quote for the current dates and quantity (debounced). */
  protected readonly quoteState = toSignal(
    toObservable(computed(() => ({ id: this.equipmentId(), value: this.formValue(), key: this.requoteKey() }))).pipe(
      debounceTime(QUOTE_DEBOUNCE_MS),
      switchMap(({ id, value }) => {
        const { startDate, endDate } = value;
        const quantity = Math.floor(Number(value.quantity));
        if (id === null || (!startDate && !endDate)) {
          return of<QuoteState>({ status: 'idle' });
        }
        const problem =
          validateRange(startDate, endDate, this.today) ??
          (Number.isFinite(quantity) && quantity >= 1 ? null : 'Choose at least one unit.');
        if (problem) {
          return of<QuoteState>({ status: 'invalid', message: problem });
        }
        const request: QuoteRequest = { equipmentId: id, startDate, endDate, quantity };
        return this.bookings.quote(request).pipe(
          map((quote): QuoteState => ({ status: 'ready', quote, request, quotedAt: Date.now() })),
          catchError((error: unknown) => {
            const apiError = toApiError(error);
            const message = Object.values(apiError.fieldErrors)[0] ?? apiError.message;
            return of<QuoteState>({ status: 'error', message });
          }),
          startWith<QuoteState>({ status: 'loading' }),
        );
      }),
    ),
    { initialValue: { status: 'idle' } as QuoteState },
  );

  protected readonly readyQuote = computed(() => {
    const state = this.quoteState();
    return state.status === 'ready' ? state : null;
  });

  protected readonly dateRangeLabel = computed(() => {
    const ready = this.readyQuote();
    return ready ? formatDateRange(ready.request.startDate, ready.request.endDate) : '';
  });

  protected readonly quoteValidUntil = computed(() => {
    const ready = this.readyQuote();
    return ready
      ? new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit' }).format(ready.quotedAt + QUOTE_LIFETIME_MS)
      : '';
  });

  ngOnInit(): void {
    // Pre-fill from /bookings/new/:id?start=&end=&qty= (sent by the details page).
    const start = this.start();
    const end = this.end();
    const quantity = Number(this.qty());
    this.form.setValue({
      startDate: isDateOnly(start) ? start : '',
      endDate: isDateOnly(end) ? end : '',
      quantity: Number.isInteger(quantity) && quantity >= 1 ? quantity : 1,
    });
  }

  protected continueToReview(): void {
    if (this.readyQuote()) {
      this.submitError.set(null);
      this.acceptTerms.setValue(false);
      this.step.set(2);
      window.scrollTo?.({ top: 0 });
    }
  }

  protected changeDates(): void {
    this.submitError.set(null);
    this.step.set(1);
  }

  /** After an expired quote or an availability conflict: back to step 1 with a fresh quote. */
  protected requote(): void {
    this.changeDates();
    this.requoteKey.update((key) => key + 1);
  }

  protected confirm(): void {
    const ready = this.readyQuote();
    if (!ready || !this.acceptTerms.value || this.submitting()) {
      return;
    }

    this.submitting.set(true);
    this.submitError.set(null);
    this.bookings.create(ready.quote.snapshotToken, true).subscribe({
      next: (order) => void this.router.navigate(['/bookings', order.orderId], { replaceUrl: true }),
      error: (error: unknown) => {
        const apiError = toApiError(error);
        // 400 = quote expired/invalid, 409 = units taken meanwhile: both need a fresh quote.
        const requote = apiError.status === 400 || apiError.status === 409;
        this.submitError.set({
          message: apiError.fieldErrors['acceptTerms'] ?? apiError.message,
          requote,
        });
        this.submitting.set(false);
      },
    });
  }
}
