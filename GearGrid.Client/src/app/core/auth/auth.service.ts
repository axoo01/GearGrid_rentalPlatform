import { HttpClient, HttpContext, HttpErrorResponse } from '@angular/common/http';
import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { Observable, firstValueFrom, map } from 'rxjs';
import { API_BASE_URL } from '../config/api.config';
import { SKIP_AUTH_REDIRECT } from '../http/http-context';
import { AuthSession, AuthSessionStore } from './auth-session.store';
import { AuthResponse, CurrentUser, LoginRequest, RegisterRequest, UserRole } from './auth.models';

/** Where each role lands after signing in (when there is no valid returnUrl). */
export const DEFAULT_ROUTE_BY_ROLE: Record<UserRole, string> = {
  Renter: '/browse',
  Provider: '/provider',
  Admin: '/admin',
};

/** setTimeout can't schedule further ahead than ~24.8 days. */
const MAX_TIMER_MS = 2_147_483_647;

/**
 * Authentication state as signals. The session (JWT + expiry + user snapshot) is persisted in
 * localStorage, restored synchronously on startup so guards can decide immediately, and then
 * re-validated against GET /api/auth/me by the app initializer.
 */
@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);
  private readonly store = inject(AuthSessionStore);
  private readonly apiBaseUrl = inject(API_BASE_URL);

  private readonly session = signal<AuthSession | null>(null);
  private expiryTimer: ReturnType<typeof setTimeout> | undefined;

  readonly currentUser = computed(() => this.session()?.user ?? null);
  readonly token = computed(() => this.session()?.token ?? null);
  readonly isAuthenticated = computed(() => this.session() !== null);
  readonly userRole = computed<UserRole | null>(() => this.session()?.user.role ?? null);

  constructor() {
    const saved = this.store.read();
    if (saved && !isExpired(saved.expiresAt)) {
      this.setSession(saved);
    } else if (saved) {
      this.store.clear();
    }

    inject(DestroyRef).onDestroy(() => clearTimeout(this.expiryTimer));
  }

  /**
   * Re-validates a restored session with GET /api/auth/me. A 401 clears it; network errors keep the
   * cached user so the app still works while the API is briefly unreachable. Never throws.
   */
  async hydrate(): Promise<void> {
    if (!this.session()) {
      return;
    }

    try {
      const user = await firstValueFrom(
        this.http.get<CurrentUser>(`${this.apiBaseUrl}/auth/me`, {
          context: new HttpContext().set(SKIP_AUTH_REDIRECT, true),
        }),
      );
      const current = this.session();
      if (current) {
        this.setSession({ ...current, user });
      }
    } catch (error) {
      if (error instanceof HttpErrorResponse && error.status === 401) {
        this.clearSession();
      }
    }
  }

  login(request: LoginRequest): Observable<CurrentUser> {
    return this.http
      .post<AuthResponse>(`${this.apiBaseUrl}/auth/login`, request)
      .pipe(map((response) => this.acceptAuthResponse(response)));
  }

  register(request: RegisterRequest): Observable<CurrentUser> {
    return this.http
      .post<AuthResponse>(`${this.apiBaseUrl}/auth/register`, request)
      .pipe(map((response) => this.acceptAuthResponse(response)));
  }

  /** Signs out and returns to the home page. */
  logout(): Promise<boolean> {
    this.clearSession();
    return this.router.navigateByUrl('/');
  }

  /**
   * Called when the API rejects our token (401). Clears the session and sends the user to log in,
   * returning them to the page they were on afterwards.
   */
  handleExpiredSession(): void {
    if (!this.session()) {
      return;
    }

    this.clearSession();
    const returnUrl = this.router.url;
    void this.router.navigate(['/login'], {
      queryParams: isSafeReturnUrl(returnUrl) && !returnUrl.startsWith('/login') ? { returnUrl } : {},
    });
  }

  /** The URL to go to after signing in: a safe in-app returnUrl, or the role's landing route. */
  redirectUrlFor(role: UserRole, returnUrl: string | null | undefined): string {
    return isSafeReturnUrl(returnUrl) ? returnUrl : DEFAULT_ROUTE_BY_ROLE[role];
  }

  hasRole(...roles: UserRole[]): boolean {
    const role = this.userRole();
    return role !== null && roles.includes(role);
  }

  private acceptAuthResponse(response: AuthResponse): CurrentUser {
    const user: CurrentUser = {
      userId: response.userId,
      fullName: response.fullName,
      email: response.email,
      role: response.role,
    };
    this.setSession({ token: response.token, expiresAt: response.expiresAt, user });
    return user;
  }

  private setSession(session: AuthSession): void {
    this.session.set(session);
    this.store.write(session);
    this.scheduleExpiry(session.expiresAt);
  }

  private clearSession(): void {
    clearTimeout(this.expiryTimer);
    this.session.set(null);
    this.store.clear();
  }

  private scheduleExpiry(expiresAt: string): void {
    clearTimeout(this.expiryTimer);
    const remaining = Date.parse(expiresAt) - Date.now();
    if (Number.isFinite(remaining) && remaining <= MAX_TIMER_MS) {
      this.expiryTimer = setTimeout(() => this.handleExpiredSession(), Math.max(0, remaining));
    }
  }
}

function isExpired(expiresAt: string): boolean {
  const time = Date.parse(expiresAt);
  return !Number.isFinite(time) || time <= Date.now();
}

/** Only same-app absolute paths: "/x" but not "//evil.com", "/\\evil.com" or "https://...". */
export function isSafeReturnUrl(url: string | null | undefined): url is string {
  return !!url && url.startsWith('/') && !url.startsWith('//') && !url.startsWith('/\\');
}
