import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Type } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { authTokenInterceptor } from '../../../core/http/auth-token.interceptor';
import { TEST_API, TEST_RECOVERY_CODES, authResponse, mfaStep, signedIn } from '../../../testing/auth-testing';
import { Register } from '../register/register';
import { Login } from './login';

const SETUP = { qrCodeDataUri: 'data:image/png;base64,iVBORw0KGgo=', manualEntryKey: 'ABCD EFGH IJKL MNOP', otpAuthUri: 'otpauth://totp/GearGrid' };

describe('Two-step sign-in screens', () => {
  let fixture: ComponentFixture<object>;
  let element: HTMLElement;
  let backend: HttpTestingController;
  let navigate: ReturnType<typeof vi.spyOn>;

  async function render(component: Type<object>): Promise<void> {
    TestBed.configureTestingModule({
      imports: [component],
      providers: [provideRouter([]), provideHttpClient(withInterceptors([authTokenInterceptor])), provideHttpClientTesting()],
    });
    backend = TestBed.inject(HttpTestingController);
    navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    fixture = TestBed.createComponent(component);
    element = fixture.nativeElement;
    await fixture.whenStable();
  }

  function type(selector: string, value: string): void {
    const input = element.querySelector<HTMLInputElement>(selector)!;
    input.value = value;
    input.dispatchEvent(new Event('input'));
  }

  async function submit(form: HTMLFormElement | null = element.querySelector('form')): Promise<void> {
    form!.dispatchEvent(new Event('submit'));
    await fixture.whenStable();
  }

  const button = (text: string) =>
    [...element.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim().startsWith(text))!;

  async function passwordStep(response: object): Promise<void> {
    await render(Login);
    type('#login-email', 'eric@geargrid.test');
    type('#login-password', 'secret12');
    await submit();
    backend.expectOne(`${TEST_API}/auth/login`).flush(response);
    await fixture.whenStable();
  }

  beforeEach(() => localStorage.clear());
  afterEach(() => backend.verify());

  it('asks for the authenticator code after a correct password', async () => {
    await passwordStep(mfaStep('MfaRequired'));

    expect(element.querySelector('#auth-title')!.textContent).toContain('Enter your code');
    expect(element.querySelector<HTMLInputElement>('#mfa-code')!.getAttribute('autocomplete')).toBe('one-time-code');
    expect(navigate).not.toHaveBeenCalled();
  });

  it('validates the code format before calling the API', async () => {
    await passwordStep(mfaStep('MfaRequired'));
    type('#mfa-code', '12ab');
    await submit();

    expect(element.querySelector('#mfa-code-error')!.textContent).toContain('valid code');
    backend.expectNone(`${TEST_API}/auth/mfa/verify`);
  });

  it('signs in with a valid code and goes to the role landing route', async () => {
    await passwordStep(mfaStep('MfaRequired'));
    type('#mfa-code', '123 456');
    await submit();

    const verify = backend.expectOne(`${TEST_API}/auth/mfa/verify`);
    expect(verify.request.headers.get('Authorization')).toBe('Bearer mfa-login-token');
    verify.flush(signedIn('Provider'));
    await fixture.whenStable();

    expect(navigate).toHaveBeenCalledWith('/provider');
  });

  it('shows a wrong-code message next to the field', async () => {
    await passwordStep(mfaStep('MfaRequired'));
    type('#mfa-code', '000000');
    await submit();
    backend.expectOne(`${TEST_API}/auth/mfa/verify`).flush(
      { status: 400, errors: { code: ["That code isn't valid. Codes change every 30 seconds; try the current one."] } },
      { status: 400, statusText: 'Bad Request' },
    );
    await fixture.whenStable();

    expect(element.querySelector('#mfa-code-error')!.textContent).toContain('Codes change every 30 seconds');
  });

  it('shows the lockout message', async () => {
    await passwordStep(mfaStep('MfaRequired'));
    type('#mfa-code', '000000');
    await submit();
    backend
      .expectOne(`${TEST_API}/auth/mfa/verify`)
      .flush({ status: 423, detail: 'Too many failed attempts. Try again in 15 minutes.' }, { status: 423, statusText: 'Locked' });
    await fixture.whenStable();

    expect(element.querySelector('[role=alert]')!.textContent).toContain('Try again in 15 minutes');
  });

  it('can sign in with a recovery code instead', async () => {
    await passwordStep(mfaStep('MfaRequired'));
    button('Lost your phone?').click();
    await fixture.whenStable();

    type('#mfa-recovery', 'aaaaa bbbbb');
    await submit();
    const verify = backend.expectOne(`${TEST_API}/auth/mfa/verify`);
    expect(verify.request.body).toEqual({ recoveryCode: 'aaaaa bbbbb' });
    verify.flush(signedIn('Admin'));
    await fixture.whenStable();

    expect(navigate).toHaveBeenCalledWith('/admin');
  });

  it('goes back to the password step when the sign-in step has timed out', async () => {
    await passwordStep(mfaStep('MfaRequired'));
    type('#mfa-code', '123456');
    await submit();
    backend.expectOne(`${TEST_API}/auth/mfa/verify`).flush({ status: 401 }, { status: 401, statusText: 'Unauthorized' });
    await fixture.whenStable();

    expect(element.querySelector('#auth-title')!.textContent).toContain('Log in to GearGrid');
    expect(element.querySelector('[role=alert]')!.textContent).toContain('timed out');
  });

  it('walks an admin through first-time setup and requires saving the recovery codes', async () => {
    await passwordStep(mfaStep('MfaSetupRequired'));
    expect(element.querySelector('#auth-title')!.textContent).toContain('Set up two-step verification');

    const start = backend.expectOne(`${TEST_API}/auth/mfa/setup`);
    expect(start.request.headers.get('Authorization')).toBe('Bearer mfa-setup-token');
    start.flush(SETUP);
    await fixture.whenStable();

    expect(element.querySelector<HTMLImageElement>('.setup__qr img')!.src).toContain('data:image/png');
    expect(element.querySelector('.setup__key')!.textContent).toContain('ABCD EFGH IJKL MNOP');

    type('#setup-code', '654321');
    await submit();
    backend
      .expectOne(`${TEST_API}/auth/mfa/enable`)
      .flush({ recoveryCodes: TEST_RECOVERY_CODES, auth: authResponse('Admin', { twoFactorEnabled: true }) });
    await fixture.whenStable();

    const shown = [...element.querySelectorAll('.codes__list code')].map((code) => code.textContent);
    expect(shown).toEqual(TEST_RECOVERY_CODES);
    const continueButton = button('Continue');
    expect(continueButton.disabled).toBe(true);

    element.querySelector<HTMLInputElement>('.codes__ack input')!.click();
    await fixture.whenStable();
    expect(continueButton.disabled).toBe(false);
    continueButton.click();

    expect(navigate).toHaveBeenCalledWith('/admin');
  });

  it('a new provider goes straight from sign-up to authenticator setup', async () => {
    await render(Register);
    type('#reg-name', 'Eric Mugisha');
    type('#reg-email', 'eric@geargrid.test');
    type('#reg-phone', '0788 654 321');
    type('#reg-password', 'secret12');
    element.querySelector<HTMLInputElement>('input[value=Provider]')!.click();
    await submit();
    backend.expectOne(`${TEST_API}/auth/register`).flush(mfaStep('MfaSetupRequired'), { status: 201, statusText: 'Created' });
    await fixture.whenStable();

    expect(element.querySelector('#auth-title')!.textContent).toContain('Set up two-step verification');
    backend.expectOne(`${TEST_API}/auth/mfa/setup`).flush(SETUP);
    await fixture.whenStable();
    expect(element.querySelector('.setup__qr img')).not.toBeNull();
    expect(navigate).not.toHaveBeenCalled();
  });
});
