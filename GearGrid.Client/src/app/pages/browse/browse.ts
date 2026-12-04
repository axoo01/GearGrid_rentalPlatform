import { Component, computed, effect, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toObservable, toSignal } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { catchError, debounceTime, map, of, startWith, switchMap } from 'rxjs';
import { EQUIPMENT_SORTS, EquipmentListItem, EquipmentSort } from '../../core/equipment/equipment.models';
import { EquipmentService } from '../../core/equipment/equipment.service';
import { PagedResult } from '../../core/http/paged-result';
import { toApiError } from '../../core/http/problem-details';
import { EquipmentCard } from '../../shared/equipment-card/equipment-card';
import { MoneyPipe } from '../../shared/pipes/money.pipe';
import { Pagination } from '../../shared/pagination/pagination';
import {
  BrowseFilters,
  DEFAULT_FILTERS,
  PAGE_SIZE,
  normalizeFilters,
  parseBrowseParams,
  sameFilters,
  toBrowseQueryParams,
  toEquipmentQuery,
} from './browse-params';

type Results =
  | { status: 'loading' }
  | { status: 'ready'; data: PagedResult<EquipmentListItem> }
  | { status: 'error'; message: string };

interface Chip {
  key: keyof BrowseFilters;
  label: string;
}

/** How long typing / changing filters waits before updating the URL and searching. */
export const FILTER_DEBOUNCE_MS = 350;

@Component({
  selector: 'app-browse',
  imports: [ReactiveFormsModule, EquipmentCard, Pagination],
  templateUrl: './browse.html',
  styleUrl: './browse.scss',
  providers: [MoneyPipe],
})
export class Browse {
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly equipment = inject(EquipmentService);
  private readonly money = inject(MoneyPipe);

  protected readonly sorts = EQUIPMENT_SORTS;
  protected readonly skeletons = Array.from({ length: 6 }, (_, index) => index);

  /** URL → state (single source of truth). */
  protected readonly state = toSignal(this.route.queryParamMap.pipe(map(parseBrowseParams)), {
    initialValue: parseBrowseParams(this.route.snapshot.queryParamMap),
  });

  protected readonly categories = toSignal(this.equipment.getCategories().pipe(catchError(() => of([]))), {
    initialValue: [],
  });
  private readonly apiCities = toSignal(this.equipment.getCities().pipe(catchError(() => of([] as string[]))), {
    initialValue: [] as string[],
  });

  /** Known cities, plus the one in the URL if it isn't listed (so the select can still show it). */
  protected readonly cities = computed(() => {
    const city = this.state().filters.city;
    const cities = this.apiCities();
    return city && !cities.includes(city) ? [city, ...cities] : cities;
  });

  /** Bumped by "Try again" to re-run the current search. */
  private readonly reloadKey = signal(0);

  protected readonly results = toSignal(
    toObservable(computed(() => ({ state: this.state(), reload: this.reloadKey() }))).pipe(
      switchMap(({ state }) =>
        this.equipment.search(toEquipmentQuery(state)).pipe(
          map((data): Results => ({ status: 'ready', data })),
          catchError((error: unknown) => of<Results>({ status: 'error', message: toApiError(error).message })),
          startWith<Results>({ status: 'loading' }),
        ),
      ),
    ),
    { initialValue: { status: 'loading' } as Results },
  );

  protected readonly form = inject(NonNullableFormBuilder).group({
    q: [DEFAULT_FILTERS.q],
    category: [DEFAULT_FILTERS.category],
    city: [DEFAULT_FILTERS.city],
    min: [DEFAULT_FILTERS.min],
    max: [DEFAULT_FILTERS.max],
    inStockOnly: [DEFAULT_FILTERS.inStockOnly],
    sort: [DEFAULT_FILTERS.sort as EquipmentSort],
  });

  protected readonly formPriceInvalid = toSignal(
    this.form.valueChanges.pipe(
      map(() => {
        const { min, max } = normalizeFilters(this.form.getRawValue());
        return min !== '' && max !== '' && Number(min) > Number(max);
      }),
    ),
    { initialValue: false },
  );

  protected readonly chips = computed<Chip[]>(() => {
    const filters = this.state().filters;
    const chips: Chip[] = [];
    if (filters.q) chips.push({ key: 'q', label: `“${filters.q}”` });
    if (filters.category) {
      const category = this.categories().find((item) => String(item.categoryId) === filters.category);
      chips.push({ key: 'category', label: category?.categoryName ?? 'Category' });
    }
    if (filters.city) chips.push({ key: 'city', label: filters.city });
    if (filters.min !== '') chips.push({ key: 'min', label: `From ${this.money.transform(Number(filters.min))}` });
    if (filters.max !== '') chips.push({ key: 'max', label: `Up to ${this.money.transform(Number(filters.max))}` });
    if (!filters.inStockOnly) chips.push({ key: 'inStockOnly', label: 'Including fully booked' });
    if (filters.sort !== 'newest') {
      chips.push({ key: 'sort', label: this.sorts.find((sort) => sort.value === filters.sort)?.label ?? filters.sort });
    }
    return chips;
  });

  constructor() {
    // URL → form (initial load, back/forward, chip removal) without re-triggering a search.
    effect(() => {
      const filters = this.state().filters;
      if (!sameFilters(normalizeFilters(this.form.getRawValue()), filters)) {
        this.form.setValue({ ...filters }, { emitEvent: false });
      }
    });

    // Form → URL, debounced. Any filter change returns to page 1.
    this.form.valueChanges
      .pipe(
        debounceTime(FILTER_DEBOUNCE_MS),
        map(() => normalizeFilters(this.form.getRawValue())),
        takeUntilDestroyed(),
      )
      .subscribe((filters) => {
        const invalidPrice = filters.min !== '' && filters.max !== '' && Number(filters.min) > Number(filters.max);
        if (!invalidPrice && !sameFilters(filters, this.state().filters)) {
          this.navigate(filters, 1);
        }
      });
  }

  protected removeChip(key: keyof BrowseFilters): void {
    this.navigate({ ...this.state().filters, [key]: DEFAULT_FILTERS[key] }, 1);
  }

  protected clearAll(): void {
    this.navigate(DEFAULT_FILTERS, 1);
  }

  protected goToPage(page: number): void {
    this.navigate(this.state().filters, page);
  }

  protected retry(): void {
    this.reloadKey.update((key) => key + 1);
  }

  private navigate(filters: BrowseFilters, page: number): void {
    void this.router.navigate([], { relativeTo: this.route, queryParams: toBrowseQueryParams(filters, page) });
  }

  protected readonly pageSize = PAGE_SIZE;
}
