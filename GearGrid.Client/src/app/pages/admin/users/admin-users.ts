import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { takeUntilDestroyed, toObservable, toSignal } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { catchError, debounceTime, map, of, startWith, switchMap } from 'rxjs';
import { AdminUser, USER_ROLES } from '../../../core/admin/admin.models';
import { AdminService } from '../../../core/admin/admin.service';
import { UserRole } from '../../../core/auth/auth.models';
import { formatTimestamp } from '../../../core/dates';
import { PagedResult } from '../../../core/http/paged-result';
import { toApiError } from '../../../core/http/problem-details';
import { ConfirmDialog } from '../../../shared/confirm-dialog/confirm-dialog';
import { Pagination } from '../../../shared/pagination/pagination';
import { SEARCH_DEBOUNCE_MS, pageParam } from '../shared/admin-params';

export const USERS_PAGE_SIZE = 10;

type Loaded =
  | { status: 'loading' }
  | { status: 'ready'; data: PagedResult<AdminUser> }
  | { status: 'error'; message: string };

interface UsersQuery {
  q: string;
  role: UserRole | null;
  page: number;
}

/** User directory: debounced name/email search, role filter and pagination, all in the URL. */
@Component({
  selector: 'app-admin-users',
  imports: [ReactiveFormsModule, Pagination, ConfirmDialog],
  templateUrl: './admin-users.html',
  styleUrl: './admin-users.scss',
})
export class AdminUsers {
  private readonly admin = inject(AdminService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  protected readonly roles = USER_ROLES;
  protected readonly formatTimestamp = formatTimestamp;

  /** `/admin/users?q=aline&role=provider&page=2` */
  protected readonly query = toSignal(
    this.route.queryParamMap.pipe(
      map(
        (params): UsersQuery => ({
          q: params.get('q')?.trim() ?? '',
          role: USER_ROLES.find((role) => role.toLowerCase() === params.get('role')?.toLowerCase()) ?? null,
          page: pageParam(params),
        }),
      ),
    ),
    { initialValue: { q: '', role: null, page: 1 } as UsersQuery },
  );

  private readonly reloadKey = signal(0);

  protected readonly state = toSignal(
    toObservable(computed(() => ({ ...this.query(), key: this.reloadKey() }))).pipe(
      switchMap(({ q, role, page }) =>
        this.admin.getUsers({ search: q, role, page, pageSize: USERS_PAGE_SIZE }).pipe(
          map((data): Loaded => ({ status: 'ready', data })),
          catchError((error: unknown) => of<Loaded>({ status: 'error', message: toApiError(error).message })),
          startWith<Loaded>({ status: 'loading' }),
        ),
      ),
    ),
    { initialValue: { status: 'loading' } as Loaded },
  );

  protected readonly search = inject(NonNullableFormBuilder).control('');

  constructor() {
    // URL → search box (initial load, back/forward) without triggering another navigation.
    effect(() => {
      const q = this.query().q;
      if (untracked(() => this.search.value.trim()) !== q) {
        this.search.setValue(q, { emitEvent: false });
      }
    });

    // Search box → URL, debounced; a new search starts at page 1.
    this.search.valueChanges
      .pipe(debounceTime(SEARCH_DEBOUNCE_MS), takeUntilDestroyed())
      .subscribe((value) => {
        const q = value.trim();
        if (q !== this.query().q) {
          this.navigate({ ...this.query(), q, page: 1 });
        }
      });
  }

  protected selectRole(role: UserRole | null): void {
    this.navigate({ ...this.query(), role, page: 1 });
  }

  protected clearSearch(): void {
    this.search.setValue('', { emitEvent: false });
    this.navigate({ ...this.query(), q: '', page: 1 });
  }

  protected goToPage(page: number): void {
    this.navigate({ ...this.query(), page });
  }

  protected retry(): void {
    this.reloadKey.update((key) => key + 1);
  }

  // Two-step reset (lost or replaced phone)

  protected readonly resetTarget = signal<AdminUser | null>(null);
  protected readonly resetting = signal(false);
  protected readonly resetError = signal<string | null>(null);

  protected resetMessage(user: AdminUser): string {
    const next =
      user.role === 'Renter'
        ? 'They can turn it back on in Security settings.'
        : 'They will set up an authenticator app again at their next sign-in.';
    return `${user.fullName} will be signed out everywhere and their recovery codes deleted. ${next} Only do this after confirming who is asking.`;
  }

  protected askReset(user: AdminUser): void {
    this.resetError.set(null);
    this.resetTarget.set(user);
  }

  protected cancelReset(): void {
    this.resetTarget.set(null);
  }

  protected confirmReset(): void {
    const user = this.resetTarget();
    if (!user) {
      return;
    }

    this.resetting.set(true);
    this.resetError.set(null);
    this.admin.resetUserMfa(user.userId).subscribe({
      next: () => {
        this.resetting.set(false);
        this.resetTarget.set(null);
        this.retry();
      },
      error: (error: unknown) => {
        this.resetting.set(false);
        this.resetError.set(toApiError(error).message);
      },
    });
  }

  private navigate({ q, role, page }: UsersQuery): void {
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: {
        ...(q ? { q } : {}),
        ...(role ? { role: role.toLowerCase() } : {}),
        ...(page > 1 ? { page } : {}),
      },
    });
  }
}
