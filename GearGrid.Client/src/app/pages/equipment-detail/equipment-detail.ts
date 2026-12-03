import { Component, computed, inject, input, signal } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { catchError, debounceTime, distinctUntilChanged, map, of, startWith, switchMap } from 'rxjs';
import { AuthService } from '../../core/auth/auth.service';
import { inclusiveDays, isDateOnly, todayDateOnly } from '../../core/dates';
import { EquipmentDetail as Detail, EquipmentListItem } from '../../core/equipment/equipment.models';
import { EquipmentService } from '../../core/equipment/equipment.service';
import { toApiError } from '../../core/http/problem-details';
import { CategoryIcon } from '../../shared/category-icon/category-icon';
import { EquipmentCard } from '../../shared/equipment-card/equipment-card';
import { MoneyPipe } from '../../shared/pipes/money.pipe';

/** Matches BookingService.MaxRentalDays on the API. */
export const MAX_RENTAL_DAYS = 90;
export const AVAILABILITY_DEBOUNCE_MS = 300;

type Loaded<T> = { status: 'loading' } | { status: 'ready'; data: T } | { status: 'error'; code: number; message: string };

type Availability =
  | { status: 'idle' }
  | { status: 'invalid'; message: string }
  | { status: 'checking' }
  | { status: 'ready'; available: number; days: number }
  | { status: 'error'; message: string };

@Component({
  selector: 'app-equipment-detail',
  imports: [ReactiveFormsModule, RouterLink, CategoryIcon, EquipmentCard, MoneyPipe],
  templateUrl: './equipment-detail.html',
  styleUrl: './equipment-detail.scss',
})
export class EquipmentDetailPage {
  private readonly equipment = inject(EquipmentService);
  private readonly router = inject(Router);
  protected readonly auth = inject(AuthService);

  /** Route parameter `:id`. */
  readonly id = input.required<string>();

  protected readonly today = todayDateOnly();
  protected readonly imageFailed = signal(false);

  private readonly numericId = computed(() => (/^\d+$/.test(this.id()) ? Number(this.id()) : null));

  protected readonly detail = toSignal(
    toObservable(this.numericId).pipe(
      switchMap((id) => {
        if (id === null) {
          return of<Loaded<Detail>>({ status: 'error', code: 404, message: 'This equipment could not be found.' });
        }
        this.imageFailed.set(false);
        return this.equipment.getById(id).pipe(
          map((data): Loaded<Detail> => ({ status: 'ready', data })),
          catchError((error: unknown) => {
            const apiError = toApiError(error);
            return of<Loaded<Detail>>({ status: 'error', code: apiError.status, message: apiError.message });
          }),
          startWith<Loaded<Detail>>({ status: 'loading' }),
        );
      }),
    ),
    { initialValue: { status: 'loading' } as Loaded<Detail> },
  );

  protected readonly item = computed(() => {
    const detail = this.detail();
    return detail.status === 'ready' ? detail.data : null;
  });

  protected readonly imageSrc = computed(() => this.equipment.imageSrc(this.item()?.imageUrl));

  protected readonly form = inject(NonNullableFormBuilder).group({
    startDate: [''],
    endDate: [''],
    quantity: [1],
  });

  private readonly range = toSignal(
    this.form.valueChanges.pipe(
      startWith(this.form.getRawValue()),
      map(() => this.form.getRawValue()),
      map(({ startDate, endDate }) => ({ startDate, endDate })),
      distinctUntilChanged((a, b) => a.startDate === b.startDate && a.endDate === b.endDate),
    ),
    { initialValue: { startDate: '', endDate: '' } },
  );

  protected readonly quantity = toSignal(
    this.form.controls.quantity.valueChanges.pipe(map((value) => Math.max(1, Math.floor(Number(value) || 1)))),
    { initialValue: 1 },
  );

  /** Live availability for the chosen dates (debounced; re-checks when the item changes). */
  protected readonly availability = toSignal(
    toObservable(computed(() => ({ id: this.numericId(), range: this.range() }))).pipe(
      debounceTime(AVAILABILITY_DEBOUNCE_MS),
      switchMap(({ id, range }) => {
        const { startDate, endDate } = range;
        if (id === null || (!startDate && !endDate)) {
          return of<Availability>({ status: 'idle' });
        }
        const problem = validateRange(startDate, endDate, this.today);
        if (problem) {
          return of<Availability>({ status: 'invalid', message: problem });
        }
        return this.equipment.getById(id, { startDate, endDate }).pipe(
          map((data): Availability => ({
            status: 'ready',
            available: data.availableQuantity,
            days: inclusiveDays(startDate, endDate),
          })),
          catchError((error: unknown) => of<Availability>({ status: 'error', message: toApiError(error).message })),
          startWith<Availability>({ status: 'checking' }),
        );
      }),
    ),
    { initialValue: { status: 'idle' } as Availability },
  );

  /** Units bookable for the chosen dates, or today's count before dates are chosen. */
  protected readonly unitsAvailable = computed(() => {
    const availability = this.availability();
    return availability.status === 'ready' ? availability.available : (this.item()?.availableQuantity ?? 0);
  });

  protected readonly estimate = computed(() => {
    const item = this.item();
    const availability = this.availability();
    if (!item || availability.status !== 'ready') {
      return null;
    }
    const quantity = this.quantity();
    const rental = item.dailyRate * availability.days * quantity;
    const deposit = item.securityDeposit * quantity;
    return { days: availability.days, quantity, rental, deposit, total: rental + deposit };
  });

  protected readonly quantityTooHigh = computed(() => {
    const availability = this.availability();
    return availability.status === 'ready' && this.quantity() > availability.available;
  });

  /** Dates are optional; if any are entered they must be valid and have enough free units. */
  protected readonly canProceed = computed(() => {
    const availability = this.availability();
    if (availability.status === 'idle') {
      // No dates yet: let them continue and pick dates in the booking flow, even if today is full.
      return true;
    }
    return availability.status === 'ready' && availability.available > 0 && !this.quantityTooHigh();
  });

  protected readonly isRenter = computed(() => this.auth.userRole() === 'Renter');

  /** `/bookings/new/:id?start=&end=&qty=` carrying whatever the visitor has chosen. */
  protected readonly bookingUrl = computed(() => {
    const id = this.numericId();
    const { startDate, endDate } = this.range();
    const queryParams: Record<string, string> = {};
    if (isDateOnly(startDate) && isDateOnly(endDate)) {
      queryParams['start'] = startDate;
      queryParams['end'] = endDate;
    }
    if (this.quantity() > 1) {
      queryParams['qty'] = String(this.quantity());
    }
    return this.router.serializeUrl(this.router.createUrlTree(['/bookings/new', id], { queryParams }));
  });

  /** Other items from the same provider (matched by company name; the API has no company filter yet). */
  protected readonly moreFromProvider = toSignal(
    toObservable(this.item).pipe(
      switchMap((item) =>
        item
          ? this.equipment.search({ keyword: item.companyName, pageSize: 12 }).pipe(
              map((page) =>
                page.items
                  .filter((other) => other.companyName === item.companyName && other.equipmentId !== item.equipmentId)
                  .slice(0, 3),
              ),
              catchError(() => of<EquipmentListItem[]>([])),
            )
          : of<EquipmentListItem[]>([]),
      ),
    ),
    { initialValue: [] as EquipmentListItem[] },
  );

  protected book(): void {
    if (!this.canProceed()) {
      return;
    }

    if (this.isRenter()) {
      void this.router.navigateByUrl(this.bookingUrl());
    } else if (!this.auth.isAuthenticated()) {
      void this.router.navigate(['/login'], { queryParams: { returnUrl: this.bookingUrl() } });
    }
  }
}

/** Client-side mirror of BookingService.ValidateRequest, so most mistakes never hit the API. */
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
