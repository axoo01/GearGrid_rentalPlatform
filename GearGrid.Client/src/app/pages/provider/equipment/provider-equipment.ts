import { Component, computed, inject, signal } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { Router, RouterLink } from '@angular/router';
import { catchError, map, of, startWith, switchMap } from 'rxjs';
import { EquipmentService } from '../../../core/equipment/equipment.service';
import { toApiError } from '../../../core/http/problem-details';
import { ProviderEquipment } from '../../../core/provider/provider.models';
import { ProviderService } from '../../../core/provider/provider.service';
import { CategoryIcon } from '../../../shared/category-icon/category-icon';
import { ConfirmDialog } from '../../../shared/confirm-dialog/confirm-dialog';
import { MoneyPipe } from '../../../shared/pipes/money.pipe';
import { StatusBadge } from '../../../shared/status-badge/status-badge';
import { ProviderGate } from '../shared/provider-gate';

type Loaded =
  | { status: 'loading' }
  | { status: 'ready'; items: ProviderEquipment[] }
  | { status: 'error'; code: number; message: string };

/** Navigation state passed by the equipment form after saving. */
export interface EquipmentNotice {
  notice?: string;
}

@Component({
  selector: 'app-provider-equipment',
  imports: [RouterLink, MoneyPipe, StatusBadge, ConfirmDialog, CategoryIcon, ProviderGate],
  templateUrl: './provider-equipment.html',
  styleUrl: './provider-equipment.scss',
  host: {
    '(document:click)': 'closeMenuOnOutsideClick($event)',
    '(document:keydown.escape)': 'openMenuId.set(null)',
  },
})
export class ProviderEquipmentList {
  private readonly provider = inject(ProviderService);
  private readonly equipment = inject(EquipmentService);

  private readonly reloadKey = signal(0);

  protected readonly state = toSignal(
    toObservable(this.reloadKey).pipe(
      switchMap(() =>
        this.provider.getEquipment().pipe(
          map((items): Loaded => ({ status: 'ready', items })),
          catchError((error: unknown) => {
            const apiError = toApiError(error);
            return of<Loaded>({ status: 'error', code: apiError.status, message: apiError.message });
          }),
          startWith<Loaded>({ status: 'loading' }),
        ),
      ),
    ),
    { initialValue: { status: 'loading' } as Loaded },
  );

  protected readonly counts = computed(() => {
    const state = this.state();
    if (state.status !== 'ready') {
      return null;
    }
    return {
      total: state.items.length,
      maintenance: state.items.filter((item) => item.status === 'Maintenance').length,
    };
  });

  /** "Saved …" message handed over by the add/edit form via navigation state. */
  protected readonly notice = signal<string | null>(
    (inject(Router).getCurrentNavigation()?.extras.state as EquipmentNotice | undefined)?.notice ?? null,
  );

  protected readonly openMenuId = signal<number | null>(null);
  protected readonly pendingDelete = signal<ProviderEquipment | null>(null);
  protected readonly deleting = signal(false);
  protected readonly deleteError = signal<string | null>(null);

  protected imageSrc(item: ProviderEquipment): string | null {
    return this.equipment.imageSrc(item.imageUrl);
  }

  protected retry(): void {
    this.reloadKey.update((key) => key + 1);
  }

  protected toggleMenu(id: number, event: Event): void {
    event.stopPropagation();
    this.openMenuId.update((current) => (current === id ? null : id));
  }

  protected closeMenuOnOutsideClick(event: Event): void {
    if (!(event.target as HTMLElement | null)?.closest?.('.row-menu')) {
      this.openMenuId.set(null);
    }
  }

  protected askDelete(item: ProviderEquipment): void {
    this.openMenuId.set(null);
    this.deleteError.set(null);
    this.pendingDelete.set(item);
  }

  protected dismissDelete(): void {
    if (!this.deleting()) {
      this.pendingDelete.set(null);
    }
  }

  protected confirmDelete(): void {
    const item = this.pendingDelete();
    if (!item || this.deleting()) {
      return;
    }

    this.deleting.set(true);
    this.provider.deleteEquipment(item.equipmentId).subscribe({
      next: () => {
        this.deleting.set(false);
        this.pendingDelete.set(null);
        this.notice.set(`${item.name} was deleted.`);
        this.reloadKey.update((key) => key + 1);
      },
      error: (error: unknown) => {
        // 409: it has rental orders. The API's message suggests Maintenance instead.
        this.deleting.set(false);
        this.deleteError.set(toApiError(error).message);
      },
    });
  }
}
