import { Component, computed, inject, signal } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { Observable, catchError, map, of, startWith, switchMap } from 'rxjs';
import { effectiveStatus } from '../../../core/booking/booking-status';
import { Clock } from '../../../core/clock';
import { formatDateRange, formatTimestamp } from '../../../core/dates';
import { PagedResult } from '../../../core/http/paged-result';
import { toApiError } from '../../../core/http/problem-details';
import { ProviderOrder, ProviderOrderTab } from '../../../core/provider/provider.models';
import { ProviderService } from '../../../core/provider/provider.service';
import { ConfirmDialog } from '../../../shared/confirm-dialog/confirm-dialog';
import { Pagination } from '../../../shared/pagination/pagination';
import { MoneyPipe } from '../../../shared/pipes/money.pipe';
import { StatusBadge } from '../../../shared/status-badge/status-badge';
import { ProviderGate } from '../shared/provider-gate';

export const ORDERS_PAGE_SIZE = 10;

type Loaded =
  | { status: 'loading' }
  | { status: 'ready'; data: PagedResult<ProviderOrder> }
  | { status: 'error'; code: number; message: string };

export type OrderActionKind = 'approve' | 'reject' | 'activate' | 'complete';

interface ActionCopy {
  heading: string;
  message: (order: ProviderOrder) => string;
  confirm: string;
  busy: string;
  done: (order: ProviderOrder) => string;
  danger: boolean;
  /** undefined = no note field; false = optional; true = required. */
  noteRequired?: boolean;
  noteLabel?: string;
}

const ACTIONS: Record<OrderActionKind, ActionCopy> = {
  approve: {
    heading: 'Approve this request?',
    message: (o) => `${o.renterName} will be notified that ${o.quantity} × ${o.equipmentName} is confirmed.`,
    confirm: 'Approve',
    busy: 'Approving…',
    done: (o) => `${o.orderReference} approved.`,
    danger: false,
    noteRequired: false,
    noteLabel: 'Note for the renter (optional), e.g. pick-up instructions',
  },
  reject: {
    heading: 'Reject this request?',
    message: (o) => `The held units are released and ${o.renterName} sees your reason.`,
    confirm: 'Reject request',
    busy: 'Rejecting…',
    done: (o) => `${o.orderReference} rejected.`,
    danger: true,
    noteRequired: true,
    noteLabel: 'Reason for the renter (required)',
  },
  activate: {
    heading: 'Mark as handed over?',
    message: (o) => `Confirm ${o.renterName} has collected ${o.quantity} × ${o.equipmentName}. The rental becomes Active.`,
    confirm: 'Mark handed over',
    busy: 'Saving…',
    done: (o) => `${o.orderReference} is now active.`,
    danger: false,
  },
  complete: {
    heading: 'Mark as returned?',
    message: (o) => `Confirm ${o.quantity} × ${o.equipmentName} came back. The rental is completed.`,
    confirm: 'Mark returned',
    busy: 'Saving…',
    done: (o) => `${o.orderReference} completed.`,
    danger: false,
  },
};

const TABS: { value: ProviderOrderTab; label: string }[] = [
  { value: 'pending', label: 'Pending' },
  { value: 'history', label: 'History' },
];

/** Provider orders queue: Pending requests and History, with per-status actions. */
@Component({
  selector: 'app-provider-orders',
  imports: [ReactiveFormsModule, MoneyPipe, Pagination, StatusBadge, ConfirmDialog, ProviderGate],
  templateUrl: './provider-orders.html',
  styleUrl: './provider-orders.scss',
})
export class ProviderOrders {
  private readonly provider = inject(ProviderService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly clock = inject(Clock);

  protected readonly tabs = TABS;
  protected readonly formatDateRange = formatDateRange;
  protected readonly formatTimestamp = formatTimestamp;

  /** `/provider/orders?status=history&page=2` */
  private readonly query = toSignal(
    this.route.queryParamMap.pipe(
      map((params) => {
        const page = Number(params.get('page'));
        return {
          tab: (params.get('status') === 'history' ? 'history' : 'pending') as ProviderOrderTab,
          page: Number.isInteger(page) && page > 1 ? page : 1,
        };
      }),
    ),
    { initialValue: { tab: 'pending' as ProviderOrderTab, page: 1 } },
  );
  protected readonly tab = computed(() => this.query().tab);

  private readonly reloadKey = signal(0);

  protected readonly state = toSignal(
    toObservable(computed(() => ({ ...this.query(), key: this.reloadKey() }))).pipe(
      switchMap(({ tab, page }) =>
        this.provider.getOrders(tab, page, ORDERS_PAGE_SIZE).pipe(
          map((data): Loaded => ({ status: 'ready', data })),
          catchError((error: unknown) => {
            const apiError = toApiError(error);
            return of<Loaded>({ status: 'error', code: apiError.status, message: apiError.message });
          }),
          startWith<Loaded>({ status: 'loading' }),
        ),
      ),
    ),
    { initialValue: { status: 'loading' } as Loaded },
  );

  protected readonly action = signal<{ kind: OrderActionKind; order: ProviderOrder } | null>(null);
  protected readonly actionCopy = computed(() => {
    const action = this.action();
    return action ? ACTIONS[action.kind] : null;
  });
  protected readonly note = inject(NonNullableFormBuilder).control('');
  private readonly noteValue = toSignal(this.note.valueChanges, { initialValue: '' });
  protected readonly confirmDisabled = computed(
    () => !!this.actionCopy()?.noteRequired && !this.noteValue().trim(),
  );
  protected readonly working = signal(false);
  protected readonly actionError = signal<string | null>(null);
  protected readonly notice = signal<string | null>(null);

  /** Which actions apply right now (a Pending hold that ran out can't be approved or rejected). */
  protected actionsFor(order: ProviderOrder): OrderActionKind[] {
    switch (effectiveStatus(order, this.clock.now())) {
      case 'Pending':
        return ['approve', 'reject'];
      case 'Approved':
        return ['activate'];
      case 'Active':
        return ['complete'];
      default:
        return [];
    }
  }

  protected label(kind: OrderActionKind): string {
    return ACTIONS[kind].confirm;
  }

  protected selectTab(tab: ProviderOrderTab): void {
    void this.router.navigate([], { relativeTo: this.route, queryParams: tab === 'pending' ? {} : { status: tab } });
  }

  protected goToPage(page: number): void {
    const tab = this.tab();
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { ...(tab === 'pending' ? {} : { status: tab }), ...(page > 1 ? { page } : {}) },
    });
  }

  protected retry(): void {
    this.reloadKey.update((key) => key + 1);
  }

  protected open(kind: OrderActionKind, order: ProviderOrder): void {
    this.note.setValue('');
    this.actionError.set(null);
    this.action.set({ kind, order });
  }

  protected dismiss(): void {
    if (!this.working()) {
      this.action.set(null);
    }
  }

  protected confirm(): void {
    const action = this.action();
    if (!action || this.working() || this.confirmDisabled()) {
      return;
    }

    const { kind, order } = action;
    const request: Observable<ProviderOrder> = {
      approve: () => this.provider.approveOrder(order.orderId, this.note.value),
      reject: () => this.provider.rejectOrder(order.orderId, this.note.value),
      activate: () => this.provider.activateOrder(order.orderId),
      complete: () => this.provider.completeOrder(order.orderId),
    }[kind]();

    this.working.set(true);
    request.subscribe({
      next: () => {
        this.working.set(false);
        this.action.set(null);
        this.notice.set(ACTIONS[kind].done(order));
        this.reloadKey.update((key) => key + 1);
      },
      error: (error: unknown) => {
        // e.g. 409 hold expired / not enough units / already handled; 400 missing reason.
        const apiError = toApiError(error);
        this.working.set(false);
        this.actionError.set(apiError.fieldErrors['notes'] ?? apiError.message);
        this.reloadKey.update((key) => key + 1);
      },
    });
  }
}
