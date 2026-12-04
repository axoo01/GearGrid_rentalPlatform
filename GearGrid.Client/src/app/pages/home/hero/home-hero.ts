import { Component, inject } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { Typewriter } from '../../../shared/typewriter/typewriter';

/**
 * Home hero: a full-width event photo under a dark scrim, the headline "Rent <typed word> for your next
 * event.", a search box that opens /browse?q=, and quick links to popular searches.
 */
@Component({
  selector: 'app-home-hero',
  imports: [ReactiveFormsModule, RouterLink, Typewriter],
  templateUrl: './home-hero.html',
  styleUrl: './home-hero.scss',
})
export class HomeHero {
  private readonly router = inject(Router);

  protected readonly search = inject(NonNullableFormBuilder).control('');

  /** Typed in the headline, in this order. */
  protected readonly words = ['sound systems', 'event tents', 'stage platforms', 'generators', 'projectors'] as const;

  protected readonly popularSearches = [
    { label: 'Tents', q: 'tent' },
    { label: 'PA systems', q: 'PA system' },
    { label: 'Generators', q: 'generator' },
    { label: 'Projectors', q: 'projector' },
    { label: 'Stages', q: 'stage' },
  ] as const;

  protected submitSearch(): void {
    const q = this.search.value.trim();
    void this.router.navigate(['/browse'], { queryParams: q ? { q } : {} });
  }
}
