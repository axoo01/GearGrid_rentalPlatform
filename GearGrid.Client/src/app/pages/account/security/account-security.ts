import { Component, OnInit, inject, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { CurrentUser } from '../../../core/auth/auth.models';
import { AuthService } from '../../../core/auth/auth.service';
import { applyServerErrors, controlError } from '../../../core/forms/form-errors';
import { toApiError } from '../../../core/http/problem-details';
import { MfaSetup } from '../../../shared/mfa/mfa-setup';
import { OTP_CODE_PATTERN } from '../../../shared/mfa/otp';
import { RecoveryCodes } from '../../../shared/mfa/recovery-codes';

type Loaded = { status: 'loading' } | { status: 'error'; message: string } | { status: 'ready'; account: CurrentUser };

/** What the page is showing below the status card. */
type Panel = 'none' | 'setup' | 'new-codes' | 'codes' | 'disable';

/**
 * /account/security: two-step verification status, recovery codes and (renters only) turning it on/off.
 * Admin and Provider accounts must keep it on.
 */
@Component({
  selector: 'app-account-security',
  imports: [ReactiveFormsModule, MfaSetup, RecoveryCodes],
  templateUrl: './account-security.html',
  styleUrl: './account-security.scss',
})
export class AccountSecurity implements OnInit {
  private readonly auth = inject(AuthService);
  private readonly fb = inject(NonNullableFormBuilder);

  protected readonly state = signal<Loaded>({ status: 'loading' });
  protected readonly panel = signal<Panel>('none');
  protected readonly newCodes = signal<string[]>([]);
  protected readonly notice = signal<string | null>(null);
  protected readonly submitting = signal(false);
  protected readonly formError = signal<string | null>(null);
  protected readonly error = controlError;

  protected readonly codesForm = this.fb.group({
    code: ['', [Validators.required, Validators.pattern(OTP_CODE_PATTERN)]],
  });

  protected readonly disableForm = this.fb.group({
    password: ['', [Validators.required, Validators.maxLength(100)]],
    code: ['', [Validators.required, Validators.pattern(OTP_CODE_PATTERN)]],
  });

  ngOnInit(): void {
    this.load();
  }

  protected load(): void {
    this.state.set({ status: 'loading' });
    this.auth.loadAccount().subscribe({
      next: (account) => this.state.set({ status: 'ready', account }),
      error: (error: unknown) => this.state.set({ status: 'error', message: toApiError(error).message }),
    });
  }

  protected open(panel: Panel): void {
    this.formError.set(null);
    this.notice.set(null);
    this.codesForm.reset();
    this.disableForm.reset();
    this.panel.set(panel);
  }

  protected setupDone(): void {
    this.panel.set('none');
    this.notice.set('Two-step verification is on. You signed in again, and other devices were signed out.');
    this.load();
  }

  protected requestNewCodes(): void {
    this.formError.set(null);
    if (this.codesForm.invalid) {
      this.codesForm.markAllAsTouched();
      return;
    }

    this.submitting.set(true);
    this.auth.regenerateRecoveryCodes(this.codesForm.controls.code.value).subscribe({
      next: (codes) => {
        this.submitting.set(false);
        this.newCodes.set(codes);
        this.panel.set('codes');
      },
      error: (error: unknown) => this.fail(error, this.codesForm),
    });
  }

  protected codesSaved(): void {
    this.panel.set('none');
    this.notice.set('New recovery codes saved. The old ones no longer work.');
    this.load();
  }

  protected disable(): void {
    this.formError.set(null);
    if (this.disableForm.invalid) {
      this.disableForm.markAllAsTouched();
      return;
    }

    const { password, code } = this.disableForm.getRawValue();
    this.submitting.set(true);
    this.auth.disableMfa(password, code).subscribe({
      next: () => {
        this.submitting.set(false);
        this.panel.set('none');
        this.notice.set('Two-step verification is off. Other devices were signed out.');
        this.load();
      },
      error: (error: unknown) => this.fail(error, this.disableForm),
    });
  }

  private fail(error: unknown, form: Parameters<typeof applyServerErrors>[0]): void {
    this.submitting.set(false);
    const apiError = toApiError(error);
    const unmatched = applyServerErrors(form, apiError.fieldErrors);
    if (unmatched.length || !Object.keys(apiError.fieldErrors).length) {
      this.formError.set(unmatched.length ? unmatched.join(' ') : apiError.message);
    }
  }
}
