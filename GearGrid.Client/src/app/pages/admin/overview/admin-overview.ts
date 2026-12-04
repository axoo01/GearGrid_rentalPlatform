import { Component, computed, inject, signal } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { Observable, catchError, map, of, startWith, switchMap } from 'rxjs';
import { AdminCompany, AdminStats } from '../../../core/admin/admin.models';
import { AdminService } from '../../../core/admin/admin.service';
import { formatTimestamp } from '../../../core/dates';
import { PagedResult } from '../../../core/http/paged-result';
import { toApiError } from '../../../core/http/problem-details';
import { StatusBadge } from '../../../shared/status-badge/status-badge';
import { CompanyReview, CompanyReviewDialog, CompanyReviewKind } from '../shared/company-review-dialog';

/** How many pending companies the overview previews. */
export const QUEUE_PREVIEW_SIZE = 5;

type Load<T> = { status: 'loading' } | { status: 'ready'; data: T } | { status: 'error'; message: string };

function load<T>(source: Observable<T>): Observable<Load<T>> {
  return source.pipe(
    map((data): Load<T> => ({ status: 'ready', data })),
    catchError((error: unknown) => of<Load<T>>({ status: 'error', message: toApiError(error).message })),
    startWith<Load<T>>({ status: 'loading' }),
  );
}

/** Admin home: platform totals and the head of the company approval queue. */
@Component({
  selector: 'app-admin-overview',
  imports: [RouterLink, StatusBadge, CompanyReviewDialog],
  templateUrl: './admin-overview.html',
  styleUrl: './admin-overview.scss',
})
export class AdminOverview {
  private readonly admin = inject(AdminService);
  protected readonly formatTimestamp = formatTimestamp;

  private readonly reloadKey = signal(0);
  private readonly reload$ = toObservable(this.reloadKey);

  protected readonly stats = toSignal(this.reload$.pipe(switchMap(() => load<AdminStats>(this.admin.getStats()))), {
    initialValue: { status: 'loading' } as Load<AdminStats>,
  });

  protected readonly queue = toSignal(
    this.reload$.pipe(switchMap(() => load<PagedResult<AdminCompany>>(this.admin.getCompanies('Pending', 1, QUEUE_PREVIEW_SIZE)))),
    { initialValue: { status: 'loading' } as Load<PagedResult<AdminCompany>> },
  );

  /** Companies reviewed from this page, shown with their new status until the next reload. */
  private readonly reviewed = signal<ReadonlyMap<number, AdminCompany>>(new Map());

  protected readonly companies = computed(() => {
    const queue = this.queue();
    const reviewed = this.reviewed();
    return queue.status === 'ready' ? queue.data.items.map((company) => reviewed.get(company.companyId) ?? company) : [];
  });

  /** Pending total, minus what was reviewed here since the last load. */
  protected readonly pendingCount = computed(() => {
    const queue = this.queue();
    return queue.status === 'ready' ? Math.max(0, queue.data.totalCount - this.reviewed().size) : null;
  });

  protected readonly review = signal<CompanyReview | null>(null);
  protected readonly notice = signal<string | null>(null);

  protected open(kind: CompanyReviewKind, company: AdminCompany): void {
    this.review.set({ kind, company });
  }

  protected onReviewed(company: AdminCompany): void {
    this.review.set(null);
    this.reviewed.update((map) => new Map(map).set(company.companyId, company));
    this.notice.set(`${company.companyName} ${company.verificationStatus === 'Approved' ? 'approved' : 'rejected'}.`);
  }

  protected retry(): void {
    this.reviewed.set(new Map());
    this.reloadKey.update((key) => key + 1);
  }
}
