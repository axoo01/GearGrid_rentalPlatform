import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { catchError, throwError } from 'rxjs';
import { API_BASE_URL } from '../config/api.config';
import { AuthService } from '../auth/auth.service';
import { SKIP_AUTH_REDIRECT } from './http-context';

/**
 * For requests to the GearGrid API only:
 * - attaches `Authorization: Bearer <jwt>` when signed in;
 * - on a 401 for a request that carried our token (expired or revoked session), clears the session
 *   and redirects to /login?returnUrl=... The error is still re-thrown so callers can stop loading.
 * Login/register 401s (bad credentials) are left for the form to display.
 */
export const authTokenInterceptor: HttpInterceptorFn = (request, next) => {
  const apiBaseUrl = inject(API_BASE_URL);
  const auth = inject(AuthService);

  if (!request.url.startsWith(apiBaseUrl)) {
    return next(request);
  }

  const token = auth.token();
  const sendsToken = !!token && !request.headers.has('Authorization');
  const outgoing = sendsToken ? request.clone({ setHeaders: { Authorization: `Bearer ${token}` } }) : request;

  return next(outgoing).pipe(
    catchError((error: unknown) => {
      if (
        sendsToken &&
        error instanceof HttpErrorResponse &&
        error.status === 401 &&
        !request.context.get(SKIP_AUTH_REDIRECT)
      ) {
        auth.handleExpiredSession();
      }

      return throwError(() => error);
    }),
  );
};
