import { ResolveFn, UrlMatcher, UrlSegment } from '@angular/router';

export type AuthMode = 'login' | 'register';

/**
 * Matches /login and /register with ONE route config, so switching between them keeps the same AuthPage
 * (the page behind the modal doesn't reload); the matched segment is exposed as the `mode` param/input.
 */
export const authMatcher: UrlMatcher = (segments: UrlSegment[]) =>
  segments.length === 1 && (segments[0].path === 'login' || segments[0].path === 'register')
    ? { consumed: segments, posParams: { mode: segments[0] } }
    : null;

export const authTitle: ResolveFn<string> = (route) =>
  route.paramMap.get('mode') === 'register' ? 'Create account · GearGrid' : 'Log in · GearGrid';
