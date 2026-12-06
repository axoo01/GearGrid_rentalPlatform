import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { authTokenInterceptor } from '../http/auth-token.interceptor';
import { TEST_API, TEST_RECOVERY_CODES, authResponse, mfaStep, seedSession, signedIn } from '../../testing/auth-testing';
import { AuthService, SignInResult } from './auth.service';

describe('AuthService two-step verification', () => {
  let backend: HttpTestingController;

  function setup(): AuthService {
    TestBed.configureTestingModule({
      providers: [provideRouter([]), provideHttpClient(withInterceptors([authTokenInterceptor])), provideHttpClientTesting()],
    });
    backend = TestBed.inject(HttpTestingController);
    return TestBed.inject(AuthService);
  }

  function login(auth: AuthService, response = mfaStep('MfaRequired')): SignInResult | undefined {
    let result: SignInResult | undefined;
    auth.login({ email: 'eric@geargrid.test', password: 'secret12' }).subscribe((value) => (result = value));
    backend.expectOne(`${TEST_API}/auth/login`).flush(response);
    return result;
  }

  beforeEach(() => localStorage.clear());
  afterEach(() => backend.verify());

  it('asks for a code without signing in, and never stores the MFA token', () => {
    const auth = setup();

    expect(login(auth)).toEqual({ kind: 'mfa-code' });
    expect(auth.isAuthenticated()).toBe(false);
    expect(auth.mfaPending()?.step).toBe('code');
    expect(localStorage.getItem('gg.auth.session')).toBeNull();
    expect(JSON.stringify({ ...localStorage })).not.toContain('mfa-login-token');
  });

  it('sends the code with the MFA token and signs in', () => {
    const auth = setup();
    login(auth);

    let role: string | undefined;
    auth.verifyMfa({ code: '123 456' }).subscribe((user) => (role = user.role));
    const verify = backend.expectOne(`${TEST_API}/auth/mfa/verify`);
    expect(verify.request.headers.get('Authorization')).toBe('Bearer mfa-login-token');
    expect(verify.request.body).toEqual({ code: '123 456' });
    verify.flush(signedIn('Provider'));

    expect(role).toBe('Provider');
    expect(auth.isAuthenticated()).toBe(true);
    expect(auth.token()).toBe('token-provider');
    expect(auth.mfaPending()).toBeNull();
  });

  it('does not redirect to /login when the MFA step has expired (the form handles it)', () => {
    const auth = setup();
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate');
    login(auth);

    let status: number | undefined;
    auth.verifyMfa({ code: '123456' }).subscribe({ error: (error) => (status = error.status) });
    backend.expectOne(`${TEST_API}/auth/mfa/verify`).flush({ status: 401 }, { status: 401, statusText: 'Unauthorized' });

    expect(status).toBe(401);
    expect(navigate).not.toHaveBeenCalled();
  });

  it('first sign-in setup uses the setup token, then enabling signs in and returns recovery codes', () => {
    const auth = setup();
    expect(login(auth, mfaStep('MfaSetupRequired'))).toEqual({ kind: 'mfa-setup' });

    auth.startMfaSetup().subscribe();
    const start = backend.expectOne(`${TEST_API}/auth/mfa/setup`);
    expect(start.request.headers.get('Authorization')).toBe('Bearer mfa-setup-token');
    start.flush({ qrCodeDataUri: 'data:image/png;base64,AAA', manualEntryKey: 'ABCD EFGH', otpAuthUri: 'otpauth://totp/x' });

    let codes: string[] | undefined;
    auth.enableMfa('123456').subscribe((value) => (codes = value));
    const enable = backend.expectOne(`${TEST_API}/auth/mfa/enable`);
    expect(enable.request.headers.get('Authorization')).toBe('Bearer mfa-setup-token');
    enable.flush({ recoveryCodes: TEST_RECOVERY_CODES, auth: authResponse('Admin', { twoFactorEnabled: true }) });

    expect(codes).toEqual(TEST_RECOVERY_CODES);
    expect(auth.userRole()).toBe('Admin');
    expect(auth.mfaPending()).toBeNull();
  });

  it('uses the session for setup when already signed in (renter turning it on)', () => {
    seedSession('Renter');
    const auth = setup();

    auth.startMfaSetup().subscribe();
    expect(backend.expectOne(`${TEST_API}/auth/mfa/setup`).request.headers.get('Authorization')).toBe('Bearer token-renter');
  });

  it('turning two-step off replaces the session', () => {
    seedSession('Renter');
    const auth = setup();

    auth.disableMfa('secret12', '123456').subscribe();
    const disable = backend.expectOne(`${TEST_API}/auth/mfa/disable`);
    expect(disable.request.body).toEqual({ password: 'secret12', code: '123456' });
    disable.flush(authResponse('Renter', { token: 'token-after-disable' }));

    expect(auth.token()).toBe('token-after-disable');
  });

  it('logging out also drops a half-finished two-step sign-in', async () => {
    const auth = setup();
    vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    login(auth);

    await auth.logout();

    expect(auth.mfaPending()).toBeNull();
  });
});
