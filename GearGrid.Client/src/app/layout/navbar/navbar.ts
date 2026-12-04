import { Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterLink, RouterLinkActive } from '@angular/router';
import { filter } from 'rxjs';
import { UserRole } from '../../core/auth/auth.models';
import { AuthService } from '../../core/auth/auth.service';
import { ThemeService } from '../../core/theme/theme.service';

export interface NavLink {
  label: string;
  path: string;
  /** Highlight only on an exact URL match (for parent routes such as /provider). */
  exact?: boolean;
}

const ANONYMOUS_LINKS: NavLink[] = [{ label: 'Browse', path: '/browse' }];

export const LINKS_BY_ROLE: Record<UserRole, NavLink[]> = {
  Renter: [
    { label: 'Browse', path: '/browse' },
    { label: 'My rentals', path: '/rentals' },
  ],
  Provider: [
    { label: 'Dashboard', path: '/provider', exact: true },
    { label: 'Equipment', path: '/provider/equipment' },
    { label: 'Orders', path: '/provider/orders' },
  ],
  Admin: [{ label: 'Admin', path: '/admin' }],
};

/**
 * Glass navigation shell: brand, role-aware links, theme switcher and account actions.
 * On small screens the links and actions collapse into a menu panel.
 */
@Component({
  selector: 'app-navbar',
  imports: [RouterLink, RouterLinkActive],
  templateUrl: './navbar.html',
  styleUrl: './navbar.scss',
  host: {
    '(document:keydown.escape)': 'closeMenu()',
    '(window:scroll)': 'onScroll()',
    '[class.scrolled]': 'scrolled()',
  },
})
export class Navbar {
  protected readonly theme = inject(ThemeService);
  protected readonly auth = inject(AuthService);
  protected readonly menuOpen = signal(false);
  /** True once the page has scrolled, so the bar can fade out content passing beneath it. */
  protected readonly scrolled = signal(false);

  protected readonly links = computed(() => {
    const role = this.auth.userRole();
    return role ? LINKS_BY_ROLE[role] : ANONYMOUS_LINKS;
  });

  protected readonly firstName = computed(() => this.auth.currentUser()?.fullName.trim().split(/\s+/)[0] ?? '');

  constructor() {
    inject(Router)
      .events.pipe(
        filter((event) => event instanceof NavigationEnd),
        takeUntilDestroyed(),
      )
      .subscribe(() => this.closeMenu());
  }

  protected onScroll(): void {
    this.scrolled.set(window.scrollY > 8);
  }

  protected toggleMenu(): void {
    this.menuOpen.update((open) => !open);
  }

  protected closeMenu(): void {
    this.menuOpen.set(false);
  }

  protected logout(): void {
    this.closeMenu();
    void this.auth.logout();
  }
}
