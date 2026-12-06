import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { authTokenInterceptor } from '../http/auth-token.interceptor';
import { TEST_API, seedSession, signedIn } from '../../testing/auth-testing';
import { AuthService, isSafeReturnUrl } from './auth.service';

describe('AuthService', () => {
  let backend: HttpTestingController;

  function setup(): AuthService {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(withInterceptors([authTokenInterceptor])),
        provideHttpClientTesting(),
      ],
    });
    backend = TestBed.inject(HttpTestingController);
    return TestBed.inject(AuthService);
  }

  beforeEach(() => localStorage.clear());
  afterEach(() => backend.verify());

  it('starts signed out', () => {
    const auth = setup();
    expect(auth.isAuthenticated()).toBe(false);
    expect(auth.currentUser()).toBeNull();
    expect(auth.userRole()).toBeNull();
    expect(auth.token()).toBeNull();
  });

  it('logs in, exposes signals and persists the session', () => {
    const auth = setup();
    let role: string | undefined;
    auth
      .login({ email: 'aline@geargrid.test', password: 'secret12' })
      .subscribe((result) => (role = result.kind === 'signed-in' ? result.user.role : result.kind));

    const request = backend.expectOne(`${TEST_API}/auth/login`);
    expect(request.request.method).toBe('POST');
    expect(request.request.headers.has('Authorization')).toBe(false);
    request.flush(signedIn('Provider', { twoFactorEnabled: true }));

    expect(role).toBe('Provider');
    expect(auth.isAuthenticated()).toBe(true);
    expect(auth.userRole()).toBe('Provider');
    expect(auth.token()).toBe('token-provider');
    expect(JSON.parse(localStorage.getItem('gg.auth.session')!).user.role).toBe('Provider');
  });

  it('restores a saved session and re-validates it with /auth/me', async () => {
    seedSession('Renter');
    const auth = setup();
    expect(auth.isAuthenticated()).toBe(true);

    const hydrated = auth.hydrate();
    const request = backend.expectOne(`${TEST_API}/auth/me`);
    expect(request.request.headers.get('Authorization')).toBe('Bearer token-renter');
    request.flush({ userId: 7, fullName: 'Aline U. Renamed', email: 'aline@geargrid.test', role: 'Renter' });
    await hydrated;

    expect(auth.currentUser()?.fullName).toBe('Aline U. Renamed');
  });

  it('clears a revoked session on startup without redirecting to /login', async () => {
    seedSession('Renter');
    const auth = setup();
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate');

    const hydrated = auth.hydrate();
    backend.expectOne(`${TEST_API}/auth/me`).flush({ status: 401 }, { status: 401, statusText: 'Unauthorized' });
    await hydrated;

    expect(auth.isAuthenticated()).toBe(false);
    expect(localStorage.getItem('gg.auth.session')).toBeNull();
    expect(navigate).not.toHaveBeenCalled();
  });

  it('keeps the cached user when the API is unreachable at startup', async () => {
    seedSession('Admin');
    const auth = setup();

    const hydrated = auth.hydrate();
    backend.expectOne(`${TEST_API}/auth/me`).error(new ProgressEvent('error'), { status: 0 });
    await hydrated;

    expect(auth.userRole()).toBe('Admin');
  });

  it('ignores an expired saved session', () => {
    seedSession('Renter', -1000);
    const auth = setup();
    expect(auth.isAuthenticated()).toBe(false);
    expect(localStorage.getItem('gg.auth.session')).toBeNull();
  });

  it('logs out and returns home', async () => {
    seedSession('Renter');
    const auth = setup();
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);

    await auth.logout();

    expect(auth.isAuthenticated()).toBe(false);
    expect(localStorage.getItem('gg.auth.session')).toBeNull();
    expect(navigate).toHaveBeenCalledWith('/');
  });

  it('picks a safe returnUrl or the role landing route', () => {
    const auth = setup();
    expect(auth.redirectUrlFor('Renter', '/rentals?tab=open')).toBe('/rentals?tab=open');
    expect(auth.redirectUrlFor('Renter', null)).toBe('/browse');
    expect(auth.redirectUrlFor('Provider', undefined)).toBe('/provider');
    expect(auth.redirectUrlFor('Admin', '//evil.example')).toBe('/admin');
    expect(auth.redirectUrlFor('Admin', 'https://evil.example')).toBe('/admin');
    expect(isSafeReturnUrl('/\\evil.example')).toBe(false);
  });
});
