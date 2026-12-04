import { Component } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';

export const ADMIN_SECTIONS = [
  { label: 'Overview', path: '/admin', exact: true },
  { label: 'Companies', path: '/admin/companies', exact: false },
  { label: 'Categories', path: '/admin/categories', exact: false },
  { label: 'Users', path: '/admin/users', exact: false },
  { label: 'Orders', path: '/admin/orders', exact: false },
] as const;

/** Admin area layout: section sub-navigation above the routed admin page. */
@Component({
  selector: 'app-admin-shell',
  imports: [RouterOutlet, RouterLink, RouterLinkActive],
  template: `
    <nav class="container admin-nav" aria-label="Admin sections">
      <div class="tabs admin-nav__tabs">
        @for (section of sections; track section.path) {
          <a class="tabs__tab" [routerLink]="section.path" routerLinkActive="tabs__tab--active"
            [routerLinkActiveOptions]="{ exact: section.exact }" ariaCurrentWhenActive="page">{{ section.label }}</a>
        }
      </div>
    </nav>
    <router-outlet />
  `,
  styles: `
    .admin-nav { padding-top: var(--space-5); }
    .admin-nav__tabs { max-width: 100%; overflow-x: auto; scrollbar-width: none; }
    .tabs__tab { flex: none; text-decoration: none; white-space: nowrap; }
  `,
})
export class AdminShell {
  protected readonly sections = ADMIN_SECTIONS;
}
