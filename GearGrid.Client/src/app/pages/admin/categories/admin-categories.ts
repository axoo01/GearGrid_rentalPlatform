import { Component, ElementRef, inject, signal, viewChild } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { AdminCategory } from '../../../core/admin/admin.models';
import { AdminService } from '../../../core/admin/admin.service';
import { applyServerErrors, controlError } from '../../../core/forms/form-errors';
import { toApiError } from '../../../core/http/problem-details';
import { ConfirmDialog } from '../../../shared/confirm-dialog/confirm-dialog';

type Loaded =
  | { status: 'loading' }
  | { status: 'ready'; items: AdminCategory[] }
  | { status: 'error'; message: string };

const byName = (a: AdminCategory, b: AdminCategory) => a.categoryName.localeCompare(b.categoryName);

/** Category list with an inline create / edit form and a guarded delete. */
@Component({
  selector: 'app-admin-categories',
  imports: [ReactiveFormsModule, ConfirmDialog],
  templateUrl: './admin-categories.html',
  styleUrl: './admin-categories.scss',
})
export class AdminCategories {
  private readonly admin = inject(AdminService);
  private readonly nameInput = viewChild<ElementRef<HTMLInputElement>>('nameInput');

  protected readonly error = controlError;
  protected readonly state = signal<Loaded>({ status: 'loading' });
  protected readonly notice = signal<string | null>(null);

  /** The category being edited; null = the form creates a new one. */
  protected readonly editing = signal<AdminCategory | null>(null);
  protected readonly form = inject(NonNullableFormBuilder).group({
    categoryName: ['', [Validators.required, Validators.maxLength(100)]],
    description: ['', [Validators.maxLength(500)]],
  });
  protected readonly saving = signal(false);
  protected readonly formError = signal<string | null>(null);

  protected readonly pendingDelete = signal<AdminCategory | null>(null);
  protected readonly deleting = signal(false);
  protected readonly deleteError = signal<string | null>(null);

  constructor() {
    this.load();
  }

  protected load(): void {
    this.state.set({ status: 'loading' });
    this.admin.getCategories().subscribe({
      next: (items) => this.state.set({ status: 'ready', items: [...items].sort(byName) }),
      error: (error: unknown) => this.state.set({ status: 'error', message: toApiError(error).message }),
    });
  }

  protected edit(category: AdminCategory): void {
    this.editing.set(category);
    this.formError.set(null);
    this.notice.set(null);
    this.form.reset({ categoryName: category.categoryName, description: category.description ?? '' });
    this.nameInput()?.nativeElement.focus();
  }

  protected cancelEdit(): void {
    this.editing.set(null);
    this.formError.set(null);
    this.form.reset({ categoryName: '', description: '' });
  }

  protected submit(): void {
    this.formError.set(null);
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }

    const editing = this.editing();
    const request = this.form.getRawValue();
    this.saving.set(true);
    (editing ? this.admin.updateCategory(editing.categoryId, request) : this.admin.createCategory(request)).subscribe({
      next: (saved) => {
        this.saving.set(false);
        this.upsert(saved);
        this.notice.set(editing ? `${saved.categoryName} updated.` : `${saved.categoryName} added.`);
        this.cancelEdit();
      },
      error: (error: unknown) => {
        const apiError = toApiError(error);
        this.saving.set(false);
        if (apiError.status === 409) {
          // Duplicate name: the conflict belongs to the name field.
          applyServerErrors(this.form, { categoryName: apiError.message });
          return;
        }
        const unmatched = applyServerErrors(this.form, apiError.fieldErrors);
        if (apiError.status === 404) {
          this.load();
        }
        this.formError.set(unmatched.length ? unmatched.join(' ') : Object.keys(apiError.fieldErrors).length ? null : apiError.message);
      },
    });
  }

  protected askDelete(category: AdminCategory): void {
    this.deleteError.set(null);
    this.pendingDelete.set(category);
  }

  protected dismissDelete(): void {
    if (!this.deleting()) {
      this.pendingDelete.set(null);
    }
  }

  protected confirmDelete(): void {
    const category = this.pendingDelete();
    if (!category || this.deleting()) {
      return;
    }
    this.deleting.set(true);
    this.admin.deleteCategory(category.categoryId).subscribe({
      next: () => {
        this.deleting.set(false);
        this.pendingDelete.set(null);
        this.remove(category.categoryId);
        if (this.editing()?.categoryId === category.categoryId) {
          this.cancelEdit();
        }
        this.notice.set(`${category.categoryName} deleted.`);
      },
      error: (error: unknown) => {
        // 409: equipment is still assigned; the API's detail says so and stays in the dialog.
        const apiError = toApiError(error);
        this.deleting.set(false);
        this.deleteError.set(apiError.message);
        if (apiError.status === 404) {
          this.remove(category.categoryId);
        }
      },
    });
  }

  protected deleteMessage(category: AdminCategory | null): string {
    if (!category) {
      return '';
    }
    return category.equipmentCount > 0
      ? `${category.equipmentCount} equipment ${category.equipmentCount === 1 ? 'item uses' : 'items use'} this category. Move them to another category first.`
      : `${category.categoryName} will no longer be available to providers or in the catalog filters.`;
  }

  private upsert(saved: AdminCategory): void {
    this.state.update((state) =>
      state.status === 'ready'
        ? { status: 'ready', items: [...state.items.filter((item) => item.categoryId !== saved.categoryId), saved].sort(byName) }
        : state,
    );
  }

  private remove(categoryId: number): void {
    this.state.update((state) =>
      state.status === 'ready' ? { status: 'ready', items: state.items.filter((item) => item.categoryId !== categoryId) } : state,
    );
  }
}
