import { Component, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterLink, RouterLinkActive } from '@angular/router';
import { filter } from 'rxjs';
import { ThemeService } from '../../core/theme/theme.service';

interface NavLink {
  label: string;
  path: string;
}

/**
 * Glass navigation shell: brand, primary links, theme switcher and account actions.
 * On small screens the links and actions collapse into a menu panel.
 * Links become role-aware (Renter / Provider / Admin) once the auth service lands.
 */
@Component({
  selector: 'app-navbar',
  imports: [RouterLink, RouterLinkActive],
  templateUrl: './navbar.html',
  styleUrl: './navbar.scss',
  host: {
    '(document:keydown.escape)': 'closeMenu()',
  },
})
export class Navbar {
  protected readonly theme = inject(ThemeService);
  protected readonly menuOpen = signal(false);

  protected readonly links: NavLink[] = [
    { label: 'Browse', path: '/browse' },
    { label: 'List equipment', path: '/provider' },
    { label: 'My rentals', path: '/rentals' },
  ];

  constructor() {
    inject(Router)
      .events.pipe(
        filter((event) => event instanceof NavigationEnd),
        takeUntilDestroyed(),
      )
      .subscribe(() => this.closeMenu());
  }

  protected toggleMenu(): void {
    this.menuOpen.update((open) => !open);
  }

  protected closeMenu(): void {
    this.menuOpen.set(false);
  }
}
