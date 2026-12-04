import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { catchError, forkJoin, map, of, startWith, switchMap } from 'rxjs';
import { formatTimestamp } from '../../../core/dates';
import { applyServerErrors, controlError } from '../../../core/forms/form-errors';
import { PHONE_PATTERN } from '../../../core/forms/patterns';
import { toApiError } from '../../../core/http/problem-details';
import { Company, CompanyUpsertRequest } from '../../../core/provider/provider.models';
import { ProviderService } from '../../../core/provider/provider.service';
import { StatusBadge } from '../../../shared/status-badge/status-badge';

type CompanyState =
  | { status: 'loading' }
  | { status: 'none' }
  | { status: 'ready'; company: Company }
  | { status: 'error'; message: string };

interface Stats {
  equipment: number;
  availableToday: number;
  pendingOrders: number;
}

const VERIFICATION_MESSAGES = {
  Pending: 'Your company is under review. You can keep editing your profile meanwhile.',
  Approved: 'Your company is live and visible to renters.',
  Rejected: 'Your company was not approved. Fix the issues below and save to resubmit for review.',
} as const;

/** Provider home: verification status, company profile (create/edit) and quick links. */
@Component({
  selector: 'app-provider-overview',
  imports: [ReactiveFormsModule, RouterLink, StatusBadge],
  templateUrl: './provider-overview.html',
  styleUrl: './provider-overview.scss',
})
export class ProviderOverview {
  private readonly provider = inject(ProviderService);

  protected readonly error = controlError;
  protected readonly formatTimestamp = formatTimestamp;
  protected readonly messages = VERIFICATION_MESSAGES;

  private readonly reloadKey = signal(0);
  /** Set after a save so the page shows the server's latest copy without refetching. */
  private readonly saved = signal<Company | null>(null);

  private readonly loaded = toSignal(
    toObservable(this.reloadKey).pipe(
      switchMap(() =>
        this.provider.getCompany().pipe(
          map((company): CompanyState => ({ status: 'ready', company })),
          catchError((error: unknown) => {
            const apiError = toApiError(error);
            return of<CompanyState>(apiError.status === 404 ? { status: 'none' } : { status: 'error', message: apiError.message });
          }),
          startWith<CompanyState>({ status: 'loading' }),
        ),
      ),
    ),
    { initialValue: { status: 'loading' } as CompanyState },
  );

  protected readonly state = computed<CompanyState>(() => {
    const saved = this.saved();
    return saved ? { status: 'ready', company: saved } : this.loaded();
  });

  protected readonly company = computed(() => {
    const state = this.state();
    return state.status === 'ready' ? state.company : null;
  });

  protected readonly approved = computed(() => this.company()?.verificationStatus === 'Approved');

  /** Equipment and pending-order counts, only once approved (the API returns 409 before that). */
  protected readonly stats = toSignal(
    toObservable(this.approved).pipe(
      switchMap((approved) =>
        approved
          ? forkJoin({
              equipment: this.provider.getEquipment(),
              pending: this.provider.getOrders('pending', 1, 1),
            }).pipe(
              map(
                ({ equipment, pending }): Stats => ({
                  equipment: equipment.length,
                  availableToday: equipment.filter((item) => item.status === 'Available').length,
                  pendingOrders: pending.totalCount,
                }),
              ),
              catchError(() => of(null)),
            )
          : of(null),
      ),
    ),
    { initialValue: null as Stats | null },
  );

  /** The form is open for new and rejected profiles; otherwise behind "Edit profile". */
  private readonly editRequested = signal(false);
  protected readonly editing = computed(() => {
    const state = this.state();
    return (
      this.editRequested() ||
      state.status === 'none' ||
      (state.status === 'ready' && state.company.verificationStatus === 'Rejected')
    );
  });

  protected readonly form = inject(NonNullableFormBuilder).group({
    companyName: ['', [Validators.required, Validators.maxLength(150)]],
    registrationNumber: ['', [Validators.required, Validators.maxLength(50)]],
    description: ['', [Validators.required, Validators.maxLength(1000)]],
    businessPhone: ['', [Validators.required, Validators.maxLength(20), Validators.pattern(PHONE_PATTERN)]],
    businessEmail: ['', [Validators.required, Validators.email, Validators.maxLength(150)]],
    city: ['', [Validators.required, Validators.maxLength(100)]],
    physicalAddress: ['', [Validators.required, Validators.maxLength(250)]],
    defaultTermsAndConditions: ['', [Validators.required]],
  });

  protected readonly submitting = signal(false);
  protected readonly formError = signal<string | null>(null);
  protected readonly notice = signal<string | null>(null);

  protected startEditing(): void {
    const company = this.company();
    if (company) {
      this.fillForm(company);
    }
    this.notice.set(null);
    this.editRequested.set(true);
  }

  protected cancelEditing(): void {
    this.editRequested.set(false);
    this.formError.set(null);
  }

  protected retry(): void {
    this.saved.set(null);
    this.reloadKey.update((key) => key + 1);
  }

  constructor() {
    // Prefill from the loaded company (rejected profiles open the form immediately) unless the
    // provider has already started typing.
    effect(() => {
      const company = this.company();
      if (company && untracked(() => this.form.pristine)) {
        untracked(() => this.fillForm(company));
      }
    });
  }

  protected submit(): void {
    this.formError.set(null);
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }

    const wasRejected = this.company()?.verificationStatus === 'Rejected';
    const isNew = this.state().status === 'none';
    this.submitting.set(true);
    this.provider.saveCompany(this.form.getRawValue() as CompanyUpsertRequest).subscribe({
      next: (company) => {
        this.submitting.set(false);
        this.saved.set(company);
        this.editRequested.set(false);
        this.form.markAsPristine();
        this.notice.set(
          isNew
            ? 'Company profile created. An admin will review it before you can list equipment.'
            : wasRejected
              ? 'Profile updated and resubmitted for review.'
              : 'Company profile saved.',
        );
      },
      error: (error: unknown) => {
        const apiError = toApiError(error);
        const unmatched = applyServerErrors(this.form, apiError.fieldErrors);
        this.formError.set(unmatched.length ? unmatched.join(' ') : apiError.message);
        this.submitting.set(false);
      },
    });
  }

  private fillForm(company: Company): void {
    this.form.reset({
      companyName: company.companyName,
      registrationNumber: company.registrationNumber,
      description: company.description,
      businessPhone: company.businessPhone,
      businessEmail: company.businessEmail,
      city: company.city,
      physicalAddress: company.physicalAddress,
      defaultTermsAndConditions: company.defaultTermsAndConditions,
    });
  }
}
