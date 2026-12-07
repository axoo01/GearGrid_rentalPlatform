import { Component, DestroyRef, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { catchError, map, of, startWith, switchMap } from 'rxjs';
import { EquipmentService } from '../../../core/equipment/equipment.service';
import { applyServerErrors, controlError } from '../../../core/forms/form-errors';
import { toApiError } from '../../../core/http/problem-details';
import {
  EquipmentStatus,
  IMAGE_EXTENSIONS,
  MAX_IMAGE_BYTES,
  ProviderEquipment,
} from '../../../core/provider/provider.models';
import { ProviderService } from '../../../core/provider/provider.service';
import { CategoryIcon } from '../../../shared/category-icon/category-icon';
import { ProviderGate } from '../shared/provider-gate';
import { EquipmentNotice } from '../equipment/provider-equipment';

type Loaded =
  | { status: 'loading' }
  | { status: 'ready'; item: ProviderEquipment | null }
  | { status: 'error'; code: number; message: string };

interface StatusOption {
  value: EquipmentStatus;
  label: string;
}

/**
 * Add (`/provider/equipment/new`) and edit (`/provider/equipment/:id/edit`) equipment.
 * Sent as multipart/form-data with an optional image (jpg/jpeg/png/webp, max 3 MB).
 */
@Component({
  selector: 'app-equipment-form',
  imports: [ReactiveFormsModule, RouterLink, CategoryIcon, ProviderGate],
  templateUrl: './equipment-form.html',
  styleUrl: './equipment-form.scss',
})
export class EquipmentForm {
  private readonly provider = inject(ProviderService);
  private readonly equipment = inject(EquipmentService);
  private readonly router = inject(Router);

  /** Route param `:id` (edit mode); absent on /new. */
  readonly id = input<string>();

  protected readonly isEdit = computed(() => !!this.id());
  protected readonly error = controlError;
  protected readonly acceptTypes = IMAGE_EXTENSIONS.join(',');

  protected readonly categories = toSignal(this.equipment.getCategories().pipe(catchError(() => of([]))), {
    initialValue: [],
  });

  /** Edit mode loads the item; add mode checks access (404/409) via the equipment list endpoint. */
  protected readonly state = toSignal(
    toObservable(this.id).pipe(
      switchMap((id) => {
        const request = id
          ? /^\d+$/.test(id)
            ? this.provider.getEquipmentById(Number(id)).pipe(map((item): Loaded => ({ status: 'ready', item })))
            : of<Loaded>({ status: 'error', code: 404, message: 'Equipment not found.' })
          : this.provider.getEquipment().pipe(map((): Loaded => ({ status: 'ready', item: null })));
        return request.pipe(
          catchError((error: unknown) => {
            const apiError = toApiError(error);
            return of<Loaded>({ status: 'error', code: apiError.status, message: apiError.message });
          }),
          startWith<Loaded>({ status: 'loading' }),
        );
      }),
    ),
    { initialValue: { status: 'loading' } as Loaded },
  );

  protected readonly item = computed(() => {
    const state = this.state();
    return state.status === 'ready' ? state.item : null;
  });

  /** "Rented" is offered only when the item is currently fully booked today; it means Available. */
  protected readonly statusOptions = computed<StatusOption[]>(() => {
    const options: StatusOption[] = [
      { value: 'Available', label: 'Available' },
      { value: 'Maintenance', label: 'Maintenance (hidden from renters)' },
    ];
    return this.item()?.status === 'Rented'
      ? [{ value: 'Rented', label: 'Rented today (stays bookable for other dates)' }, ...options]
      : options;
  });

  protected readonly form = inject(NonNullableFormBuilder).group({
    categoryId: [0, [Validators.required, Validators.min(1)]],
    name: ['', [Validators.required, Validators.maxLength(150)]],
    serialOrAssetCode: ['', [Validators.required, Validators.maxLength(100)]],
    description: ['', [Validators.required, Validators.maxLength(1000)]],
    dailyRate: [0, [Validators.required, Validators.min(0.01), Validators.max(100_000_000)]],
    securityDeposit: [0, [Validators.required, Validators.min(0), Validators.max(100_000_000)]],
    totalQuantity: [1, [Validators.required, Validators.min(1), Validators.max(100_000), Validators.pattern(/^\d+$/)]],
    status: ['Available' as EquipmentStatus],
    specificTerms: [''],
  });

  protected readonly imageFile = signal<File | null>(null);
  protected readonly imageError = signal<string | null>(null);
  protected readonly previewUrl = signal<string | null>(null);
  protected readonly currentImage = computed(() => this.equipment.imageSrc(this.item()?.imageUrl));

  protected readonly submitting = signal(false);
  protected readonly formError = signal<string | null>(null);

  constructor() {
    effect(() => {
      const item = this.item();
      if (item) {
        untracked(() =>
          this.form.reset({
            categoryId: item.categoryId,
            name: item.name,
            serialOrAssetCode: item.serialOrAssetCode,
            description: item.description,
            dailyRate: item.dailyRate,
            securityDeposit: item.securityDeposit,
            totalQuantity: item.totalQuantity,
            status: item.status,
            specificTerms: item.specificTerms ?? '',
          }),
        );
      }
    });

    inject(DestroyRef).onDestroy(() => this.revokePreview());
  }

  protected onFileSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0] ?? null;
    this.imageError.set(null);
    if (!file) {
      return;
    }

    const extension = file.name.slice(file.name.lastIndexOf('.')).toLowerCase();
    if (!IMAGE_EXTENSIONS.includes(extension)) {
      this.imageError.set('Only .jpg, .jpeg, .png or .webp images are allowed.');
      input.value = '';
      return;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      this.imageError.set('The image must be 3 MB or smaller.');
      input.value = '';
      return;
    }

    this.revokePreview();
    this.imageFile.set(file);
    this.previewUrl.set(URL.createObjectURL(file));
  }

  protected clearSelectedImage(input: HTMLInputElement): void {
    input.value = '';
    this.imageFile.set(null);
    this.imageError.set(null);
    this.revokePreview();
  }

  protected submit(): void {
    this.formError.set(null);
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }

    const value = this.form.getRawValue();
    const payload = {
      ...value,
      categoryId: Number(value.categoryId),
      dailyRate: Number(value.dailyRate),
      securityDeposit: Number(value.securityDeposit),
      totalQuantity: Number(value.totalQuantity),
      status: this.isEdit() ? value.status : undefined,
      image: this.imageFile(),
    };

    const item = this.item();
    const request = item ? this.provider.updateEquipment(item.equipmentId, payload) : this.provider.createEquipment(payload);

    this.submitting.set(true);
    request.subscribe({
      next: (saved) => {
        const state: EquipmentNotice = { notice: `${saved.name} was ${item ? 'updated' : 'added'}.` };
        void this.router.navigate(['/provider/equipment'], { state });
      },
      error: (error: unknown) => {
        const apiError = toApiError(error);
        const { image, ...fieldErrors } = apiError.fieldErrors;
        if (image) {
          this.imageError.set(image);
        }
        const unmatched = applyServerErrors(this.form, fieldErrors);
        this.formError.set(unmatched.length ? unmatched.join(' ') : apiError.message);
        this.submitting.set(false);
      },
    });
  }

  private revokePreview(): void {
    const url = this.previewUrl();
    if (url) {
      URL.revokeObjectURL(url);
      this.previewUrl.set(null);
    }
  }
}
