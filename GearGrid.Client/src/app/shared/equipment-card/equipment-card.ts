import { Component, computed, inject, input, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { EquipmentListItem } from '../../core/equipment/equipment.models';
import { EquipmentService } from '../../core/equipment/equipment.service';
import { CategoryIcon } from '../category-icon/category-icon';
import { MoneyPipe } from '../pipes/money.pipe';

/**
 * Renter-facing equipment card: one rounded image area (photo or category icon), category, name,
 * provider · city, availability and daily rate. Asset/serial codes are provider-only and never shown.
 */
@Component({
  selector: 'app-equipment-card',
  imports: [RouterLink, CategoryIcon, MoneyPipe],
  template: `
    @let equipment = item();
    <a class="card glass" [routerLink]="['/equipment', equipment.equipmentId]">
      <div class="card__media">
        @if (imageSrc() && !imageFailed()) {
          <img [src]="imageSrc()" [alt]="equipment.name" loading="lazy" (error)="imageFailed.set(true)" />
        } @else {
          <app-category-icon class="card__icon" [category]="equipment.categoryName" />
        }
      </div>
      <div class="card__body">
        <p class="card__category">{{ equipment.categoryName }}</p>
        <h3 class="card__title">{{ equipment.name }}</h3>
        <p class="card__meta">{{ equipment.companyName }} · {{ equipment.city }}</p>
        @if (showAvailability()) {
          <p class="card__stock" [class.card__stock--out]="equipment.availableQuantity === 0">
            {{ equipment.availableQuantity === 0 ? 'Fully booked today' : equipment.availableQuantity + ' of ' + equipment.totalQuantity + ' available' }}
          </p>
        }
        <div class="card__footer">
          <p class="card__price">
            <strong>{{ equipment.dailyRate | money }}</strong> <span>/ day</span>
          </p>
          <span class="card__cta">View &amp; book</span>
        </div>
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
}
