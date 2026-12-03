import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { API_BASE_URL } from '../config/api.config';
import { TokenStorage } from '../auth/token-storage';
import { authTokenInterceptor } from './auth-token.interceptor';

describe('authTokenInterceptor', () => {
  let http: HttpClient;
  let backend: HttpTestingController;
  let apiBaseUrl: string;

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({
      providers: [provideHttpClient(withInterceptors([authTokenInterceptor])), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpClient);
    backend = TestBed.inject(HttpTestingController);
    apiBaseUrl = TestBed.inject(API_BASE_URL);
  });

  afterEach(() => backend.verify());

  it('points at the local API by default', () => {
    expect(apiBaseUrl).toBe('http://localhost:5249/api');
  });

  it('adds the bearer token to API requests', () => {
    TestBed.inject(TokenStorage).set('abc.def.ghi');
    http.get(`${apiBaseUrl}/auth/me`).subscribe();
    const request = backend.expectOne(`${apiBaseUrl}/auth/me`);
    expect(request.request.headers.get('Authorization')).toBe('Bearer abc.def.ghi');
    request.flush({});
  });

  it('does not send the token to other origins or when signed out', () => {
    TestBed.inject(TokenStorage).set('abc.def.ghi');
    http.get('https://example.com/data').subscribe();
    backend.expectOne('https://example.com/data').flush({});

    TestBed.inject(TokenStorage).clear();
    http.get(`${apiBaseUrl}/equipment`).subscribe();
    const request = backend.expectOne(`${apiBaseUrl}/equipment`);
    expect(request.request.headers.has('Authorization')).toBe(false);
    request.flush({});
  });
});
