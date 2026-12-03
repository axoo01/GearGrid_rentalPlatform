import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { seedSession } from '../../testing/auth-testing';
import { authGuard, guestGuard, roleGuard } from './auth.guards';

@Component({ template: 'page' })
class Page {}

describe('auth guards', () => {
  async function navigate(url: string): Promise<string> {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([
          { path: '', component: Page },
          { path: 'login', component: Page, canActivate: [guestGuard] },
          { path: 'browse', component: Page },
          { path: 'account', component: Page, canActivate: [authGuard] },
          { path: 'rentals', component: Page, canActivate: [roleGuard('Renter')] },
          { path: 'provider', component: Page, canActivate: [roleGuard('Provider')] },
          { path: 'admin', component: Page, canActivate: [roleGuard('Admin')] },
        ]),
      ],
    });
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl(url);
    return TestBed.inject(Router).url;
  }

  beforeEach(() => localStorage.clear());

  it('authGuard sends anonymous users to /login with a returnUrl', async () => {
    expect(await navigate('/account?tab=1')).toBe('/login?returnUrl=%2Faccount%3Ftab%3D1');
  });

  it('authGuard lets signed-in users through', async () => {
    seedSession('Provider');
    expect(await navigate('/account')).toBe('/account');
  });

  it('roleGuard sends anonymous users to /login with a returnUrl', async () => {
    expect(await navigate('/admin')).toBe('/login?returnUrl=%2Fadmin');
  });

  it('roleGuard allows the matching role', async () => {
    seedSession('Renter');
    expect(await navigate('/rentals')).toBe('/rentals');
  });

  it('roleGuard redirects other roles to their own landing route', async () => {
    seedSession('Renter');
    expect(await navigate('/admin')).toBe('/browse');
  });

  it('roleGuard redirects a provider away from renter pages', async () => {
    seedSession('Provider');
    expect(await navigate('/rentals')).toBe('/provider');
  });

  it('guestGuard sends signed-in users to their landing route or returnUrl', async () => {
    seedSession('Admin');
    expect(await navigate('/login')).toBe('/admin');
  });

  it('guestGuard lets anonymous users reach /login', async () => {
    expect(await navigate('/login')).toBe('/login');
  });
});
