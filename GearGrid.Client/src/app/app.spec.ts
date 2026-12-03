import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { App } from './app';
import { seedSession } from './testing/auth-testing';

describe('App', () => {
  beforeEach(async () => {
    localStorage.clear();
    document.documentElement.removeAttribute('data-theme');
    await TestBed.configureTestingModule({
      imports: [App],
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    }).compileComponents();
  });

  it('renders the glass navbar shell', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;
    expect(element.querySelector('app-navbar nav.glass')).toBeTruthy();
    expect(element.querySelector('.brand')?.textContent).toContain('GearGrid');
  });

  it('switches between dark and light themes from the navbar', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const toggle = (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('.theme-toggle')!;

    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');

    toggle.click();
    await fixture.whenStable();
    expect(document.documentElement.getAttribute('data-theme')).toBe('light');
    expect(localStorage.getItem('gg.theme')).toBe('light');
    expect(toggle.getAttribute('aria-label')).toBe('Switch to dark mode');

    toggle.click();
    await fixture.whenStable();
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
  });

  it('opens and closes the mobile menu', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;
    const menu = element.querySelector<HTMLButtonElement>('.menu-toggle')!;

    menu.click();
    await fixture.whenStable();
    expect(menu.getAttribute('aria-expanded')).toBe('true');
    expect(element.querySelector('.nav--open')).toBeTruthy();

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await fixture.whenStable();
    expect(menu.getAttribute('aria-expanded')).toBe('false');
  });
});

describe('Navbar links by role', () => {
  async function renderAs(role?: 'Renter' | 'Provider' | 'Admin'): Promise<ComponentFixture<App>> {
    localStorage.clear();
    if (role) {
      seedSession(role);
    }
    TestBed.configureTestingModule({
      imports: [App],
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    });
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    return fixture;
  }

  const linkLabels = (fixture: ComponentFixture<App>) =>
    [...(fixture.nativeElement as HTMLElement).querySelectorAll('.nav__link')].map((link) => link.textContent?.trim());
  const actionsText = (fixture: ComponentFixture<App>) =>
    (fixture.nativeElement as HTMLElement).querySelector('.nav__actions')?.textContent ?? '';

  it('anonymous: Browse plus Log in / Sign up', async () => {
    const fixture = await renderAs();
    expect(linkLabels(fixture)).toEqual(['Browse']);
    expect(actionsText(fixture)).toContain('Log in');
    expect(actionsText(fixture)).toContain('Sign up');
  });

  it('renter: Browse and My rentals', async () => {
    expect(linkLabels(await renderAs('Renter'))).toEqual(['Browse', 'My rentals']);
  });

  it('provider: Dashboard, Equipment and Orders', async () => {
    expect(linkLabels(await renderAs('Provider'))).toEqual(['Dashboard', 'Equipment', 'Orders']);
  });

  it('admin: Admin only, with the user name and a working Log out', async () => {
    const fixture = await renderAs('Admin');
    const element = fixture.nativeElement as HTMLElement;
    expect(linkLabels(fixture)).toEqual(['Admin']);
    expect(element.querySelector('.nav__user-name')?.textContent).toContain('Aline');

    const logout = [...element.querySelectorAll<HTMLButtonElement>('.nav__actions button')].find(
      (button) => button.textContent?.trim() === 'Log out',
    )!;
    logout.click();
    await fixture.whenStable();

    expect(localStorage.getItem('gg.auth.session')).toBeNull();
    expect(linkLabels(fixture)).toEqual(['Browse']);
    expect(actionsText(fixture)).toContain('Log in');
  });
});
