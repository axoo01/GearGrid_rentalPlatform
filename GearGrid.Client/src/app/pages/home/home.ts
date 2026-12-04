import { Component, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { catchError, map, of, startWith } from 'rxjs';
import { AuthService } from '../../core/auth/auth.service';
import { EquipmentListItem } from '../../core/equipment/equipment.models';
import { EquipmentService } from '../../core/equipment/equipment.service';
import { EquipmentCard } from '../../shared/equipment-card/equipment-card';
import { MoneyPipe } from '../../shared/pipes/money.pipe';
import { Receipt } from '../../shared/receipt/receipt';

type Featured = { status: 'loading' } | { status: 'ready'; items: EquipmentListItem[] } | { status: 'error' };

@Component({
  selector: 'app-home',
  imports: [ReactiveFormsModule, RouterLink, EquipmentCard, MoneyPipe, Receipt],
  templateUrl: './home.html',
  styleUrl: './home.scss',
})
export class Home {
  private readonly router = inject(Router);
  protected readonly auth = inject(AuthService);

  protected readonly search = inject(NonNullableFormBuilder).control('');
  protected readonly skeletons = [0, 1, 2];

  protected readonly featured = toSignal(
    inject(EquipmentService)
      .search({ sort: 'newest', pageSize: 3 })
      .pipe(
        map((page): Featured => ({ status: 'ready', items: page.items })),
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

  /** Illustrative receipt in the hero (not live data). */
  protected readonly exampleQuote = { daily: 50_000, days: 2, units: 1, deposit: 100_000 };

  protected submitSearch(): void {
    const q = this.search.value.trim();
    void this.router.navigate(['/browse'], { queryParams: q ? { q } : {} });
  }
}
