import { Component, computed, inject, signal } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { catchError, map, of, startWith, switchMap } from 'rxjs';
import { AdminOrder, ORDER_STATUSES } from '../../../core/admin/admin.models';
import { AdminService } from '../../../core/admin/admin.service';
import { OrderStatus } from '../../../core/booking/booking.models';
import { formatDateRange, formatTimestamp } from '../../../core/dates';
import { PagedResult } from '../../../core/http/paged-result';
import { toApiError } from '../../../core/http/problem-details';
import { Pagination } from '../../../shared/pagination/pagination';
import { MoneyPipe } from '../../../shared/pipes/money.pipe';
import { StatusBadge } from '../../../shared/status-badge/status-badge';
import { pageParam } from '../shared/admin-params';

export const ADMIN_ORDERS_PAGE_SIZE = 10;

type Loaded =
  | { status: 'loading' }
  | { status: 'ready'; data: PagedResult<AdminOrder> }
  | { status: 'error'; message: string };

/** Read-only monitor of every order on the platform, filterable by status. */
@Component({
  selector: 'app-admin-orders',
  imports: [MoneyPipe, Pagination, StatusBadge],
  templateUrl: './admin-orders.html',
  styleUrl: './admin-orders.scss',
})
export class AdminOrders {
  private readonly admin = inject(AdminService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  protected readonly statuses = ORDER_STATUSES;
  protected readonly formatDateRange = formatDateRange;
  protected readonly formatTimestamp = formatTimestamp;

  /** `/admin/orders?status=active&page=2` */
  protected readonly query = toSignal(
    this.route.queryParamMap.pipe(
      map((params) => ({
        status: ORDER_STATUSES.find((status) => status.toLowerCase() === params.get('status')?.toLowerCase()) ?? null,
        page: pageParam(params),
      })),
    ),
    { initialValue: { status: null as OrderStatus | null, page: 1 } },
  );

  private readonly reloadKey = signal(0);

  protected readonly state = toSignal(
    toObservable(computed(() => ({ ...this.query(), key: this.reloadKey() }))).pipe(
      switchMap(({ status, page }) =>
        this.admin.getOrders(status, page, ADMIN_ORDERS_PAGE_SIZE).pipe(
          map((data): Loaded => ({ status: 'ready', data })),
          catchError((error: unknown) => of<Loaded>({ status: 'error', message: toApiError(error).message })),
          startWith<Loaded>({ status: 'loading' }),
        ),
      ),
    ),
    { initialValue: { status: 'loading' } as Loaded },
  );

  protected selectStatus(value: string): void {
    const status = ORDER_STATUSES.find((item) => item === value) ?? null;
    void this.router.navigate([], { relativeTo: this.route, queryParams: status ? { status: status.toLowerCase() } : {} });
  }

  protected goToPage(page: number): void {
    const status = this.query().status;
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { ...(status ? { status: status.toLowerCase() } : {}), ...(page > 1 ? { page } : {}) },
    });
  }

  protected retry(): void {
    this.reloadKey.update((key) => key + 1);
  }
}
