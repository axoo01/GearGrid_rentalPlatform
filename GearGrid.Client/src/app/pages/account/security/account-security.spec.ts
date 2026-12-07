import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { CurrentUser } from '../../../core/auth/auth.models';
import { authTokenInterceptor } from '../../../core/http/auth-token.interceptor';
import { TEST_API, TEST_RECOVERY_CODES, authResponse, seedSession } from '../../../testing/auth-testing';
import { AccountSecurity } from './account-security';

function account(overrides: Partial<CurrentUser> = {}): CurrentUser {
  return {
    userId: 7,
    fullName: 'Aline Uwase',
    email: 'aline@geargrid.test',
    role: 'Renter',
    twoFactorEnabled: false,
    twoFactorRequired: false,
    recoveryCodesLeft: 0,
    ...overrides,
  };
}

describe('Security settings page', () => {
  let fixture: ComponentFixture<AccountSecurity>;
  let element: HTMLElement;
  let backend: HttpTestingController;

  async function render(user: CurrentUser): Promise<void> {
    localStorage.clear();
    seedSession(user.role);
    TestBed.configureTestingModule({
      imports: [AccountSecurity],
      providers: [provideRouter([]), provideHttpClient(withInterceptors([authTokenInterceptor])), provideHttpClientTesting()],
    });
    backend = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(AccountSecurity);
    element = fixture.nativeElement;
    fixture.detectChanges();
    backend.expectOne(`${TEST_API}/auth/me`).flush(user);
    await fixture.whenStable();
  }

  const button = (text: string) =>
    [...element.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim().startsWith(text)) ?? null;

  function type(selector: string, value: string): void {
    const input = element.querySelector<HTMLInputElement>(selector)!;
    input.value = value;
    input.dispatchEvent(new Event('input'));
  }

  afterEach(() => backend.verify());

  it('shows two-step as off for a renter and lets them turn it on', async () => {
    await render(account());
    expect(element.querySelector('.status')!.textContent?.trim()).toBe('Off');

    button('Turn on two-step verification')!.click();
    await fixture.whenStable();
    backend
      .expectOne(`${TEST_API}/auth/mfa/setup`)
      .flush({ qrCodeDataUri: 'data:image/png;base64,AAA', manualEntryKey: 'ABCD EFGH', otpAuthUri: 'otpauth://totp/x' });
    await fixture.whenStable();

    type('#setup-code', '123456');
    element.querySelector<HTMLFormElement>('.setup__form')!.dispatchEvent(new Event('submit'));
    await fixture.whenStable();
    backend
      .expectOne(`${TEST_API}/auth/mfa/enable`)
      .flush({ recoveryCodes: TEST_RECOVERY_CODES, auth: authResponse('Renter', { twoFactorEnabled: true }) });
    await fixture.whenStable();

    element.querySelector<HTMLInputElement>('.codes__ack input')!.click();
    await fixture.whenStable();
    button('Done')!.click();
    await fixture.whenStable();

    backend.expectOne(`${TEST_API}/auth/me`).flush(account({ twoFactorEnabled: true, recoveryCodesLeft: 10 }));
    await fixture.whenStable();
    expect(element.querySelector('.status')!.textContent?.trim()).toBe('On');
    expect(element.textContent).toContain('10 of 10');
    expect(element.querySelector('[role=status]')!.textContent).toContain('Two-step verification is on');
  });

  it('does not offer turning it off to providers, where it is required', async () => {
    await render(account({ role: 'Provider', twoFactorEnabled: true, twoFactorRequired: true, recoveryCodesLeft: 8 }));

    expect(element.textContent).toContain('Provider accounts must keep two-step verification on.');
    expect(button('Turn off')).toBeNull();
    expect(button('Get new recovery codes')).not.toBeNull();
  });

  it('warns when recovery codes are running low', async () => {
    await render(account({ twoFactorEnabled: true, recoveryCodesLeft: 2 }));
    expect(element.textContent).toContain("You're running low on recovery codes");
  });

  it('replaces recovery codes after a current code', async () => {
    await render(account({ twoFactorEnabled: true, recoveryCodesLeft: 4 }));
    button('Get new recovery codes')!.click();
    await fixture.whenStable();

    type('#codes-code', '123456');
    element.querySelector<HTMLFormElement>('form')!.dispatchEvent(new Event('submit'));
    await fixture.whenStable();
    const request = backend.expectOne(`${TEST_API}/auth/mfa/recovery-codes`);
    expect(request.request.body).toEqual({ code: '123456' });
    request.flush({ recoveryCodes: TEST_RECOVERY_CODES });
    await fixture.whenStable();

    expect(element.querySelectorAll('.codes__list code').length).toBe(10);
  });

  it('lets a renter turn it off with password and code', async () => {
    await render(account({ twoFactorEnabled: true, recoveryCodesLeft: 10 }));
    button('Turn off')!.click();
    await fixture.whenStable();

    type('#disable-password', 'secret12');
    type('#disable-code', '123456');
    element.querySelector<HTMLFormElement>('form')!.dispatchEvent(new Event('submit'));
    await fixture.whenStable();
    const request = backend.expectOne(`${TEST_API}/auth/mfa/disable`);
    expect(request.request.body).toEqual({ password: 'secret12', code: '123456' });
    request.flush(authResponse('Renter'));
    await fixture.whenStable();

    backend.expectOne(`${TEST_API}/auth/me`).flush(account());
    await fixture.whenStable();
    expect(element.querySelector('.status')!.textContent?.trim()).toBe('Off');
  });

  it('shows a wrong password next to the field', async () => {
    await render(account({ twoFactorEnabled: true, recoveryCodesLeft: 10 }));
    button('Turn off')!.click();
    await fixture.whenStable();

    type('#disable-password', 'wrong-pass');
    type('#disable-code', '123456');
    element.querySelector<HTMLFormElement>('form')!.dispatchEvent(new Event('submit'));
    await fixture.whenStable();
    backend
      .expectOne(`${TEST_API}/auth/mfa/disable`)
      .flush({ status: 400, errors: { password: ["That password isn't right."] } }, { status: 400, statusText: 'Bad Request' });
    await fixture.whenStable();

    expect(element.querySelector('#disable-password-error')!.textContent).toContain("isn't right");
  });
});
