import { Component, computed, inject, input, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { EquipmentListItem } from '../../core/equipment/equipment.models';
import { EquipmentService } from '../../core/equipment/equipment.service';
import { CategoryIcon } from '../category-icon/category-icon';
import { MoneyPipe } from '../pipes/money.pipe';

/**
 * Renter-facing equipment card. The 4:3 photo carries the category and availability as glass chips and
 * the name and provider · city over a dark scrim at its bottom edge; the daily rate and call to action sit
 * in a slim row below. Without a photo, the category icon fills the frame. Asset/serial codes are
 * provider-only and never shown.
 */
@Component({
  selector: 'app-equipment-card',
  imports: [RouterLink, CategoryIcon, MoneyPipe],
  template: `
    @let equipment = item();
    <a class="card glass" [routerLink]="['/equipment', equipment.equipmentId]">
      <div class="card__media" [class.card__media--empty]="!showPhoto()">
        @if (showPhoto()) {
          <img [src]="imageSrc()" [alt]="equipment.name" loading="lazy" (error)="imageFailed.set(true)" />
        } @else {
          <app-category-icon class="card__icon" [category]="equipment.categoryName" />
        }
        <span class="card__chip card__chip--category">{{ equipment.categoryName }}</span>
        @if (showAvailability()) {
          <span class="card__chip card__chip--stock" [class.card__chip--out]="equipment.availableQuantity === 0">
            <span class="card__dot" aria-hidden="true"></span>
            {{ equipment.availableQuantity === 0 ? 'Fully booked today' : equipment.availableQuantity + ' of ' + equipment.totalQuantity + ' available' }}
          </span>
        }
        <div class="card__overlay">
          <h3 class="card__title">{{ equipment.name }}</h3>
          <p class="card__meta">{{ equipment.companyName }} · {{ equipment.city }}</p>
        </div>
      </div>
      <div class="card__footer">
        <p class="card__price">
          <strong>{{ equipment.dailyRate | money }}</strong> <span>/ day</span>
        </p>
        <span class="card__cta">
          View &amp; book
          <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M6 3.5 10.5 8 6 12.5" /></svg>
        </span>
      </div>
    </a>
  `,
  styleUrl: './equipment-card.scss',
})
export class EquipmentCard {
  private readonly equipment = inject(EquipmentService);

  readonly item = input.required<EquipmentListItem>();
  readonly showAvailability = input(true);

  protected readonly imageFailed = signal(false);
  protected readonly imageSrc = computed(() => this.equipment.imageSrc(this.item().imageUrl));
  protected readonly showPhoto = computed(() => !!this.imageSrc() && !this.imageFailed());
}
