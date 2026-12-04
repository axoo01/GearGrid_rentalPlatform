import { provideHttpClient } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { EquipmentListItem } from '../../core/equipment/equipment.models';
import { listItem } from '../../testing/equipment-testing';
import { EquipmentCard } from './equipment-card';

describe('EquipmentCard', () => {
  function render(item: EquipmentListItem, showAvailability = true): HTMLElement {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideRouter([])] });
    const fixture = TestBed.createComponent(EquipmentCard);
    fixture.componentRef.setInput('item', item);
    fixture.componentRef.setInput('showAvailability', showAvailability);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  it('overlays the name and provider on the photo, with category and stock chips', () => {
    const element = render(listItem({ imageUrl: '/images/equipment/speaker.jpg', availableQuantity: 3 }));

    expect(element.querySelector('a')!.getAttribute('href')).toBe('/equipment/15');
    expect(element.querySelector('.card__media img')!.getAttribute('alt')).toBe('JBL PRX815 powered speaker');
    expect(element.querySelector('.card__overlay .card__title')!.textContent).toContain('JBL PRX815 powered speaker');
    expect(element.querySelector('.card__overlay .card__meta')!.textContent).toContain('Kigali Sound Co · Kigali');
    expect(element.querySelector('.card__chip--category')!.textContent).toContain('Audio & Lighting');
    expect(element.querySelector('.card__chip--stock')!.textContent).toContain('3 of 4 available');
    expect(element.querySelector('.card__price')!.textContent).toContain('RF45,000');
  });

  it('marks fully booked items and falls back to the category icon without a photo', () => {
    const element = render(listItem({ availableQuantity: 0 }));

    expect(element.querySelector('.card__chip--out')!.textContent).toContain('Fully booked today');
    expect(element.querySelector('.card__media img')).toBeNull();
    expect(element.querySelector('.card__media--empty app-category-icon')).not.toBeNull();
  });

  it('can hide the availability chip', () => {
    const element = render(listItem(), false);
    expect(element.querySelector('.card__chip--stock')).toBeNull();
  });
});
