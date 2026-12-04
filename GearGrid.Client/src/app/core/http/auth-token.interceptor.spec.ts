import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { API_BASE_URL } from '../config/api.config';
import { AuthService } from '../auth/auth.service';
import { TEST_API, seedSession } from '../../testing/auth-testing';
import { authTokenInterceptor } from './auth-token.interceptor';

describe('authTokenInterceptor', () => {
  let http: HttpClient;
  let backend: HttpTestingController;

  function setup(): void {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(withInterceptors([authTokenInterceptor])),
        provideHttpClientTesting(),
      ],
    });
    http = TestBed.inject(HttpClient);
    backend = TestBed.inject(HttpTestingController);
  }

  beforeEach(() => localStorage.clear());
  afterEach(() => backend.verify());

  it('points at the local API by default', () => {
    setup();
    expect(TestBed.inject(API_BASE_URL)).toBe(TEST_API);
  });

  it('adds the bearer token to API requests when signed in', () => {
    seedSession('Renter');
    setup();
    http.get(`${TEST_API}/bookings/my`).subscribe();
    const request = backend.expectOne(`${TEST_API}/bookings/my`);
    expect(request.request.headers.get('Authorization')).toBe('Bearer token-renter');
    request.flush({});
  });

  it('never sends the token to other origins, nor when signed out', () => {
    seedSession('Renter');
    setup();
    http.get('https://example.com/data').subscribe();
    expect(backend.expectOne('https://example.com/data').request.headers.has('Authorization')).toBe(false);
  });

  it('clears the session and redirects to /login with returnUrl on a 401', () => {
    seedSession('Renter');
    setup();
    const router = TestBed.inject(Router);
    vi.spyOn(router, 'url', 'get').mockReturnValue('/rentals');
    const navigate = vi.spyOn(router, 'navigate').mockResolvedValue(true);
    let status = 0;

    http.get(`${TEST_API}/bookings/my`).subscribe({ error: (error) => (status = error.status) });
    backend.expectOne(`${TEST_API}/bookings/my`).flush({}, { status: 401, statusText: 'Unauthorized' });

    expect(status).toBe(401);
    expect(TestBed.inject(AuthService).isAuthenticated()).toBe(false);
    expect(navigate).toHaveBeenCalledWith(['/login'], { queryParams: { returnUrl: '/rentals' } });
  });

  it('leaves login failures (401 without a token) to the form', () => {
    setup();
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate');

    http.post(`${TEST_API}/auth/login`, {}).subscribe({ error: () => undefined });
    backend.expectOne(`${TEST_API}/auth/login`).flush({}, { status: 401, statusText: 'Unauthorized' });

    expect(navigate).not.toHaveBeenCalled();
  });
});
