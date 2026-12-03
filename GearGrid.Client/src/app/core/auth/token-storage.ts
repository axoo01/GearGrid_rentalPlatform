import { Injectable } from '@angular/core';

const TOKEN_KEY = 'gg.auth.token';

/**
 * Minimal JWT persistence. The full auth service (login/register/current user, expiry handling)
 * builds on this in the auth feature branch.
 */
@Injectable({ providedIn: 'root' })
export class TokenStorage {
  get(): string | null {
    try {
      return localStorage.getItem(TOKEN_KEY);
    } catch {
      return null;
    }
  }

  set(token: string): void {
    try {
      localStorage.setItem(TOKEN_KEY, token);
    } catch {
      // Storage unavailable (private mode, blocked site data); the session simply won't persist.
    }
  }

  clear(): void {
    try {
      localStorage.removeItem(TOKEN_KEY);
    } catch {
      // Ignore: nothing to clear.
    }
  }
}
