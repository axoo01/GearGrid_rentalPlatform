import { HttpClient, HttpContext, HttpErrorResponse } from '@angular/common/http';
import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { Observable, firstValueFrom, map } from 'rxjs';
import { API_BASE_URL } from '../config/api.config';
import { SKIP_AUTH_REDIRECT } from '../http/http-context';
import { AuthSession, AuthSessionStore } from './auth-session.store';
import {
  AuthResponse,
  CurrentUser,
  LoginRequest,
  LoginResponse,
  MfaEnabledResponse,
  MfaSetupResponse,
  MfaVerifyRequest,
  RecoveryCodesResponse,
  RegisterRequest,
  UserRole,
} from './auth.models';

/** Where sign-in stands after a correct password. */
export type SignInResult =
  | { kind: 'signed-in'; user: CurrentUser }
  /** Enter a code from the authenticator app. */
  | { kind: 'mfa-code' }
  /** Admin/Provider without two-step yet: add an authenticator app first. */
  | { kind: 'mfa-setup' };

interface PendingMfa {
  token: string;
  expiresAt: string;
  step: 'code' | 'setup';
}

/** The fields kept in the saved session (the two-step status is fetched fresh when needed). */
function snapshot(user: CurrentUser): CurrentUser {
  return { userId: user.userId, fullName: user.fullName, email: user.email, role: user.role };
}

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

  /** A two-step sign-in in progress. Memory only: a reload starts sign-in again, which is intended. */
  private readonly pendingMfa = signal<PendingMfa | null>(null);
  readonly mfaPending = this.pendingMfa.asReadonly();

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
        this.setSession({ ...current, user: snapshot(user) });
      }
    } catch (error) {
      if (error instanceof HttpErrorResponse && error.status === 401) {
        this.clearSession();
      }
    }
  }

  /**
   * Step 1 of signing in. Either signs in straight away, or (two-step verification) keeps a short MFA
   * token in memory and tells the caller which step comes next.
   */
  login(request: LoginRequest): Observable<SignInResult> {
    return this.http
      .post<LoginResponse>(`${this.apiBaseUrl}/auth/login`, request)
      .pipe(map((response) => this.acceptLoginResponse(response)));
  }

  /** Renters are signed in straight away; Providers continue to authenticator setup. */
  register(request: RegisterRequest): Observable<SignInResult> {
    return this.http
      .post<LoginResponse>(`${this.apiBaseUrl}/auth/register`, request)
      .pipe(map((response) => this.acceptLoginResponse(response)));
  }

  /** Step 2: a code from the authenticator app (or a recovery code) completes sign-in. */
  verifyMfa(request: MfaVerifyRequest): Observable<CurrentUser> {
    return this.http
      .post<LoginResponse>(`${this.apiBaseUrl}/auth/mfa/verify`, request, this.mfaTokenOptions())
      .pipe(
        map((response) => {
          if (response.status !== 'Authenticated' || !response.auth) {
            throw new Error('Unexpected sign-in response.');
          }
          return this.acceptAuthResponse(response.auth);
        }),
      );
  }

  /**
   * Starts adding an authenticator app: a QR code and a key to type in. Uses the setup token from
   * sign-in when there is one (Admin/Provider first sign-in), otherwise the current session.
   */
  startMfaSetup(): Observable<MfaSetupResponse> {
    return this.http.post<MfaSetupResponse>(`${this.apiBaseUrl}/auth/mfa/setup`, null, this.mfaTokenOptions());
  }

  /** Confirms the app with its first code. Turns two-step on, signs in with a fresh session, returns recovery codes. */
  enableMfa(code: string): Observable<string[]> {
    return this.http
      .post<MfaEnabledResponse>(`${this.apiBaseUrl}/auth/mfa/enable`, { code }, this.mfaTokenOptions())
      .pipe(
        map((response) => {
          this.acceptAuthResponse(response.auth);
          return response.recoveryCodes;
        }),
      );
  }

  /** Renters only: turns two-step off (needs the password and a current code). */
  disableMfa(password: string, code: string): Observable<CurrentUser> {
    return this.http
      .post<AuthResponse>(`${this.apiBaseUrl}/auth/mfa/disable`, { password, code })
      .pipe(map((response) => this.acceptAuthResponse(response)));
  }

  /** Replaces the recovery codes; the old ones stop working. */
  regenerateRecoveryCodes(code: string): Observable<string[]> {
    return this.http
      .post<RecoveryCodesResponse>(`${this.apiBaseUrl}/auth/mfa/recovery-codes`, { code })
      .pipe(map((response) => response.recoveryCodes));
  }

  /** GET /api/auth/me, including the two-step status, and refreshes the cached user. */
  loadAccount(): Observable<CurrentUser> {
    return this.http.get<CurrentUser>(`${this.apiBaseUrl}/auth/me`).pipe(
      map((user) => {
        const current = this.session();
        if (current) {
          this.setSession({ ...current, user: snapshot(user) });
        }
        return user;
      }),
    );
  }

  /** Abandons a half-finished two-step sign-in (e.g. "Back" or closing the modal). */
  cancelMfa(): void {
    this.pendingMfa.set(null);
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

  private acceptLoginResponse(response: LoginResponse): SignInResult {
    if (response.status === 'Authenticated' && response.auth) {
      this.pendingMfa.set(null);
      return { kind: 'signed-in', user: this.acceptAuthResponse(response.auth) };
    }

    if (!response.mfaToken || !response.mfaTokenExpiresAt) {
      throw new Error('Unexpected sign-in response.');
    }

    const step = response.status === 'MfaSetupRequired' ? 'setup' : 'code';
    this.pendingMfa.set({ token: response.mfaToken, expiresAt: response.mfaTokenExpiresAt, step });
    return { kind: step === 'setup' ? 'mfa-setup' : 'mfa-code' };
  }

  /**
   * Requests made during a two-step sign-in carry the short MFA token instead of a session.
   * The interceptor leaves requests that already have an Authorization header alone, so a 401 here
   * (token expired) comes back to the form instead of redirecting.
   */
  private mfaTokenOptions(): { headers?: Record<string, string>; context?: HttpContext } {
    const pending = this.pendingMfa();
    return pending
      ? { headers: { Authorization: `Bearer ${pending.token}` }, context: new HttpContext().set(SKIP_AUTH_REDIRECT, true) }
      : {};
  }

  private acceptAuthResponse(response: AuthResponse): CurrentUser {
    const user: CurrentUser = {
      userId: response.userId,
      fullName: response.fullName,
      email: response.email,
      role: response.role,
    };
    this.pendingMfa.set(null);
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
    this.pendingMfa.set(null);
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
