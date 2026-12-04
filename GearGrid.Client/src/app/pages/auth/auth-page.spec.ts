import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { TEST_API } from '../../testing/auth-testing';
import { page } from '../../testing/equipment-testing';
import { AuthPage } from './auth-page';
import { authMatcher, authTitle } from './auth-routing';

@Component({ template: 'home' })
class HomeStub {}

describe('Auth modal page', () => {
  let harness: RouterTestingHarness;
  let backend: HttpTestingController;

  async function open(url: string): Promise<HTMLElement> {
    localStorage.clear();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter(
          [
            { path: '', component: HomeStub },
            { matcher: authMatcher, title: authTitle, component: AuthPage },
          ],
          withComponentInputBinding(),
        ),
      ],
    });
    backend = TestBed.inject(HttpTestingController);
    harness = await RouterTestingHarness.create();
    await harness.navigateByUrl(url);
    // The home page behind the modal loads its featured listings.
    backend.match((req) => req.url === `${TEST_API}/equipment`).forEach((req) => req.flush(page([])));
    await harness.fixture.whenStable();
    return harness.routeNativeElement as HTMLElement;
  }

  afterEach(() => backend.verify());

  it('shows the login form in a modal over the inert home page', async () => {
    const element = await open('/login');

    expect(element.querySelector('app-home')!.hasAttribute('inert')).toBe(true);
    expect(element.querySelector('dialog.auth-modal')!.hasAttribute('open')).toBe(true);
    expect(element.querySelector('#login-email')).not.toBeNull();
    expect(element.querySelector('.auth__eyebrow')!.textContent).toContain('Welcome back');
    expect(element.querySelector('.auth__switch a')!.getAttribute('href')).toBe('/register');
    expect(document.title).toBe('Log in · GearGrid');
  });

  it('switches to sign-up in place from the link under the form, keeping the page and query params', async () => {
    const element = await open('/login?returnUrl=%2Frentals');
    const home = element.querySelector('app-home');
    expect(element.querySelector('.auth__switch a')!.getAttribute('href')).toBe('/register?returnUrl=%2Frentals');

    await harness.navigateByUrl('/register?returnUrl=%2Frentals');
    const after = harness.routeNativeElement as HTMLElement;

    expect(after.querySelector('app-home')).toBe(home);
    expect(after.querySelector('#reg-name')).not.toBeNull();
    expect(after.querySelector('#login-email')).toBeNull();
    expect(document.title).toBe('Create account · GearGrid');
    expect(after.querySelector('.auth__eyebrow')!.textContent).toContain('Join GearGrid');
    expect(after.querySelector('.auth__switch a')!.getAttribute('href')).toBe('/login?returnUrl=%2Frentals');
  });

  it('preselects the Provider role from ?role=Provider', async () => {
    const element = await open('/register?role=Provider');
    expect(element.querySelector<HTMLInputElement>('input[value=Provider]')!.checked).toBe(true);
  });

  it('closes back to the home page', async () => {
    const element = await open('/login');
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl');

    element.querySelector<HTMLButtonElement>('.auth-modal__close')!.click();
    expect(navigate).toHaveBeenCalledWith('/');
  });
});
