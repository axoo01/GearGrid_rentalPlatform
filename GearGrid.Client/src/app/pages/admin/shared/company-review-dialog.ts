import { Component, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule } from '@angular/forms';
import { AdminCompany } from '../../../core/admin/admin.models';
import { AdminService } from '../../../core/admin/admin.service';
import { toApiError } from '../../../core/http/problem-details';
import { ConfirmDialog } from '../../../shared/confirm-dialog/confirm-dialog';

export type CompanyReviewKind = 'approve' | 'reject';

export interface CompanyReview {
  kind: CompanyReviewKind;
  company: AdminCompany;
}

const COPY = {
  approve: {
    heading: 'Approve this company?',
    message: (c: AdminCompany) => `${c.companyName} (${c.ownerName}) can list equipment and receive bookings right away.`,
    confirm: 'Approve',
    busy: 'Approving…',
    noteLabel: 'Note for the provider (optional)',
    danger: false,
  },
  reject: {
    heading: 'Reject this company?',
    message: (c: AdminCompany) => `${c.ownerName} sees your reason and can fix the profile to resubmit it.`,
    confirm: 'Reject company',
    busy: 'Rejecting…',
    noteLabel: 'Reason for the provider (required)',
    danger: true,
  },
} as const;

/**
 * Approve / reject confirmation for a Pending company, built on the shared ConfirmDialog.
 * The rejection reason is required (sent as `notes`, stored as `adminNotes`). Emits the updated company.
 */
@Component({
  selector: 'app-company-review-dialog',
  imports: [ReactiveFormsModule, ConfirmDialog],
  template: `
    @let current = review();
    @let text = copy();
    <app-confirm-dialog
      [open]="!!current"
      [heading]="text?.heading ?? ''"
      [message]="current && text ? text.message(current.company) : ''"
      [confirmLabel]="text?.confirm ?? 'Confirm'"
      dismissLabel="Back"
      [busyLabel]="text?.busy ?? 'Saving…'"
      [danger]="!!text?.danger"
      [busy]="working()"
      [confirmDisabled]="confirmDisabled()"
      [error]="error()"
      (confirmed)="confirm()"
      (dismissed)="dismiss()"
    >
      @if (text) {
        <div class="field review-note">
          <label class="field__label" for="review-note">{{ text.noteLabel }}</label>
          <textarea class="input" id="review-note" rows="3" maxlength="1000" [formControl]="note"></textarea>
        </div>
      }
    </app-confirm-dialog>
  `,
  styles: `.review-note { margin-top: var(--space-4); }`,
})
export class CompanyReviewDialog {
  private readonly admin = inject(AdminService);

  readonly review = input<CompanyReview | null>(null);
  readonly reviewed = output<AdminCompany>();
  readonly closed = output<void>();

  protected readonly copy = computed(() => {
    const review = this.review();
    return review ? COPY[review.kind] : null;
  });
  protected readonly note = inject(NonNullableFormBuilder).control('');
  private readonly noteValue = toSignal(this.note.valueChanges, { initialValue: '' });
  protected readonly working = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly confirmDisabled = computed(() => this.review()?.kind === 'reject' && !this.noteValue().trim());

  constructor() {
    // Fresh note and error each time the dialog opens for a company.
    effect(() => {
      this.review();
      untracked(() => {
        this.note.setValue('');
        this.error.set(null);
      });
    });
  }

  protected dismiss(): void {
    if (!this.working()) {
      this.closed.emit();
    }
  }

  protected confirm(): void {
    const review = this.review();
    if (!review || this.working() || this.confirmDisabled()) {
      return;
    }
    const { kind, company } = review;
    const request =
      kind === 'approve'
        ? this.admin.approveCompany(company.companyId, this.note.value)
        : this.admin.rejectCompany(company.companyId, this.note.value);

    this.working.set(true);
    request.subscribe({
      next: (updated) => {
        this.working.set(false);
        this.reviewed.emit(updated);
      },
      error: (error: unknown) => {
        // 409 = already reviewed by someone else; 400 = missing reason.
        const apiError = toApiError(error);
        this.working.set(false);
        this.error.set(apiError.fieldErrors['notes'] ?? apiError.message);
      },
    });
  }
}
