import { Component, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { catchError, map, of, startWith } from 'rxjs';
import { AuthService } from '../../core/auth/auth.service';
import { EquipmentListItem } from '../../core/equipment/equipment.models';
import { EquipmentService } from '../../core/equipment/equipment.service';
import { EquipmentCard } from '../../shared/equipment-card/equipment-card';
import { MoneyPipe } from '../../shared/pipes/money.pipe';
import { Receipt } from '../../shared/receipt/receipt';
import { HomeHero } from './hero/home-hero';

/** Featured rentals on the home page: the first listing whose name matches each keyword, in this order. */
export const FEATURED_PICKS = ['tent', 'generator', 'projector'] as const;

/** How many listings to look through (the API maximum page size). */
export const FEATURED_POOL_SIZE = 50;

/**
 * Picks one listing per keyword (case-insensitive name match, newest first). Slots with no match are
 * filled with the newest remaining listings, so the row stays full while the catalog changes.
 */
export function pickFeatured(items: EquipmentListItem[], picks: readonly string[] = FEATURED_PICKS): EquipmentListItem[] {
  const chosen: EquipmentListItem[] = [];
  for (const keyword of picks) {
    const match = items.find((item) => !chosen.includes(item) && item.name.toLowerCase().includes(keyword));
    if (match) {
      chosen.push(match);
    }
  }
  for (const item of items) {
    if (chosen.length >= picks.length) {
      break;
    }
    if (!chosen.includes(item)) {
      chosen.push(item);
    }
  }
  return chosen;
}

type Featured = { status: 'loading' } | { status: 'ready'; items: EquipmentListItem[] } | { status: 'error' };

@Component({
  selector: 'app-home',
  imports: [RouterLink, EquipmentCard, MoneyPipe, Receipt, HomeHero],
  templateUrl: './home.html',
  styleUrl: './home.scss',
})
export class Home {
  protected readonly auth = inject(AuthService);

  protected readonly skeletons = [0, 1, 2];

  protected readonly featured = toSignal(
    inject(EquipmentService)
      .search({ sort: 'newest', pageSize: FEATURED_POOL_SIZE })
      .pipe(
        map((page): Featured => ({ status: 'ready', items: pickFeatured(page.items) })),
        catchError(() => of<Featured>({ status: 'error' })),
        startWith<Featured>({ status: 'loading' }),
      ),
    { initialValue: { status: 'loading' } as Featured },
  );

  /** Providers already have an account; send them to their dashboard instead of sign-up. */
  protected readonly providerCta = computed(() =>
    this.auth.userRole() === 'Provider'
      ? { label: 'Go to your dashboard', link: '/provider', params: {} }
      : { label: 'List your equipment', link: '/register', params: { role: 'Provider' } },
  );

  /** Illustrative receipt in "How GearGrid works" (not live data). */
  protected readonly exampleQuote = { daily: 50_000, days: 2, units: 1, deposit: 100_000 };
}
