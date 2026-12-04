import { Component, computed, inject, signal } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { catchError, map, of, startWith, switchMap, tap } from 'rxjs';
import { AdminCompany } from '../../../core/admin/admin.models';
import { AdminService } from '../../../core/admin/admin.service';
import { formatTimestamp } from '../../../core/dates';
import { PagedResult } from '../../../core/http/paged-result';
import { toApiError } from '../../../core/http/problem-details';
import { VerificationStatus } from '../../../core/provider/provider.models';
import { Pagination } from '../../../shared/pagination/pagination';
import { StatusBadge } from '../../../shared/status-badge/status-badge';
import { pageParam } from '../shared/admin-params';
import { CompanyReview, CompanyReviewDialog, CompanyReviewKind } from '../shared/company-review-dialog';

export const COMPANIES_PAGE_SIZE = 10;

/** URL value of each tab (`?status=`); Pending is the default and has no param. */
export type CompanyTab = 'pending' | 'approved' | 'rejected' | 'all';

const TABS: { value: CompanyTab; label: string; status: VerificationStatus | null }[] = [
  { value: 'pending', label: 'Pending', status: 'Pending' },
  { value: 'approved', label: 'Approved', status: 'Approved' },
  { value: 'rejected', label: 'Rejected', status: 'Rejected' },
  { value: 'all', label: 'All', status: null },
];

type Loaded =
  | { status: 'loading' }
  | { status: 'ready'; data: PagedResult<AdminCompany> }
  | { status: 'error'; message: string };

/** Company verification queue with status tabs, pagination and approve / reject. */
@Component({
  selector: 'app-admin-companies',
  imports: [Pagination, StatusBadge, CompanyReviewDialog],
  templateUrl: './admin-companies.html',
  styleUrl: './admin-companies.scss',
})
export class AdminCompanies {
  private readonly admin = inject(AdminService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  protected readonly tabs = TABS;
  protected readonly formatTimestamp = formatTimestamp;

  /** `/admin/companies?status=rejected&page=2` */
  private readonly query = toSignal(
    this.route.queryParamMap.pipe(
      map((params) => ({
        tab: (TABS.find((tab) => tab.value === params.get('status'))?.value ?? 'pending') as CompanyTab,
        page: pageParam(params),
      })),
    ),
    { initialValue: { tab: 'pending' as CompanyTab, page: 1 } },
  );
  protected readonly tab = computed(() => this.query().tab);

  private readonly reloadKey = signal(0);

  protected readonly state = toSignal(
    toObservable(computed(() => ({ ...this.query(), key: this.reloadKey() }))).pipe(
      tap(() => this.reviewed.set(new Map())),
      switchMap(({ tab, page }) =>
        this.admin.getCompanies(TABS.find((item) => item.value === tab)!.status, page, COMPANIES_PAGE_SIZE).pipe(
          map((data): Loaded => ({ status: 'ready', data })),
          catchError((error: unknown) => of<Loaded>({ status: 'error', message: toApiError(error).message })),
          startWith<Loaded>({ status: 'loading' }),
        ),
      ),
    ),
    { initialValue: { status: 'loading' } as Loaded },
  );

  /** Reviewed on this page: shown with the new status immediately, kept in place until the next load. */
  private readonly reviewed = signal<ReadonlyMap<number, AdminCompany>>(new Map());

  protected readonly companies = computed(() => {
    const state = this.state();
    const reviewed = this.reviewed();
    return state.status === 'ready' ? state.data.items.map((company) => reviewed.get(company.companyId) ?? company) : [];
  });

  protected readonly expanded = signal<number | null>(null);
  protected readonly review = signal<CompanyReview | null>(null);
  protected readonly notice = signal<string | null>(null);

  protected selectTab(tab: CompanyTab): void {
    this.notice.set(null);
    void this.router.navigate([], { relativeTo: this.route, queryParams: tab === 'pending' ? {} : { status: tab } });
  }

  protected goToPage(page: number): void {
    const tab = this.tab();
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { ...(tab === 'pending' ? {} : { status: tab }), ...(page > 1 ? { page } : {}) },
    });
  }

  protected toggleDetails(companyId: number): void {
    this.expanded.update((current) => (current === companyId ? null : companyId));
  }

  protected open(kind: CompanyReviewKind, company: AdminCompany): void {
    this.review.set({ kind, company });
  }

  protected onReviewed(company: AdminCompany): void {
    this.review.set(null);
    this.reviewed.update((map) => new Map(map).set(company.companyId, company));
    this.notice.set(`${company.companyName} ${company.verificationStatus === 'Approved' ? 'approved' : 'rejected'}.`);
  }

  protected retry(): void {
    this.reloadKey.update((key) => key + 1);
  }
}
