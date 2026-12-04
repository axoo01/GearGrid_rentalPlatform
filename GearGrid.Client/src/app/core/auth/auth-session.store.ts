import { Injectable } from '@angular/core';
import { CurrentUser } from './auth.models';

/** What we persist between visits: the JWT, its expiry and a snapshot of the signed-in user. */
export interface AuthSession {
  token: string;
  /** UTC ISO timestamp. */
  expiresAt: string;
  user: CurrentUser;
}

const SESSION_KEY = 'gg.auth.session';

/** localStorage persistence for the auth session. Every access is guarded: storage can be unavailable. */
@Injectable({ providedIn: 'root' })
export class AuthSessionStore {
  read(): AuthSession | null {
    try {
      const raw = localStorage.getItem(SESSION_KEY);
      if (!raw) {
        return null;
      }

      const session = JSON.parse(raw) as Partial<AuthSession>;
      return session.token && session.expiresAt && session.user ? (session as AuthSession) : null;
    } catch {
      return null;
    }
  }

  write(session: AuthSession): void {
    try {
      localStorage.setItem(SESSION_KEY, JSON.stringify(session));
    } catch {
      // Storage unavailable (private mode, blocked site data): the session lasts for this tab only.
    }
  }

  clear(): void {
    try {
      localStorage.removeItem(SESSION_KEY);
    } catch {
      // Nothing to clear.
    }
  }
}
