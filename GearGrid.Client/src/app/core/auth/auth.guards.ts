import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { AuthService, DEFAULT_ROUTE_BY_ROLE } from './auth.service';
import { UserRole } from './auth.models';

/** Signed-in users only. Others go to /login?returnUrl=<the page they wanted>. */
export const authGuard: CanActivateFn = (_route, state) => {
  const auth = inject(AuthService);
  return auth.isAuthenticated()
    ? true
    : inject(Router).createUrlTree(['/login'], { queryParams: { returnUrl: state.url } });
};

/**
 * Signed-in users with one of the given roles. Anonymous users go to log in (with returnUrl);
 * signed-in users with another role go to their own landing route instead of an error page.
 */
export function roleGuard(...allowed: UserRole[]): CanActivateFn {
  return (_route, state) => {
    const auth = inject(AuthService);
    const router = inject(Router);
    const role = auth.userRole();

    if (!role) {
      return router.createUrlTree(['/login'], { queryParams: { returnUrl: state.url } });
    }

    return allowed.includes(role) ? true : router.parseUrl(DEFAULT_ROUTE_BY_ROLE[role]);
  };
}

/** For /login and /register: signed-in users are sent on to where they would land after signing in. */
export const guestGuard: CanActivateFn = (route) => {
  const auth = inject(AuthService);
  const role = auth.userRole();
  return role ? inject(Router).parseUrl(auth.redirectUrlFor(role, route.queryParamMap.get('returnUrl'))) : true;
};
