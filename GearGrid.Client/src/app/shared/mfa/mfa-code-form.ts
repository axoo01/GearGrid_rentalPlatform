import { Component, inject, output, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { CurrentUser } from '../../core/auth/auth.models';
import { AuthService } from '../../core/auth/auth.service';
import { applyServerErrors, controlError } from '../../core/forms/form-errors';
import { toApiError } from '../../core/http/problem-details';
import { OTP_CODE_PATTERN, RECOVERY_CODE_PATTERN } from './otp';

/**
 * Second sign-in step: the 6-digit code from the authenticator app, or a recovery code instead.
 * Emits `signedIn` with the user, or `expired` when the short sign-in step has timed out.
 */
@Component({
  selector: 'app-mfa-code-form',
  imports: [ReactiveFormsModule],
  template: `
    <form class="mfa" [formGroup]="form" (ngSubmit)="submit()" novalidate>
      @if (formError(); as message) {
        <div class="alert" role="alert">{{ message }}</div>
      }

      @if (useRecoveryCode()) {
        <div class="field">
          <label class="field__label" for="mfa-recovery">Recovery code</label>
          <input
            class="input mfa__input mfa__input--recovery"
            id="mfa-recovery"
            formControlName="recoveryCode"
            autocomplete="off"
            autocapitalize="characters"
            spellcheck="false"
            placeholder="XXXXX-XXXXX"
            [attr.aria-invalid]="!!error(form.controls.recoveryCode, 'Recovery code')"
            aria-describedby="mfa-recovery-error"
          />
          @if (error(form.controls.recoveryCode, 'Recovery code'); as message) {
            <p class="field__error" id="mfa-recovery-error">{{ message }}</p>
          }
        </div>
      } @else {
        <div class="field">
          <label class="field__label" for="mfa-code">6-digit code</label>
          <input
            class="input mfa__input"
            id="mfa-code"
            formControlName="code"
            inputmode="numeric"
            autocomplete="one-time-code"
            maxlength="7"
            placeholder="123 456"
            [attr.aria-invalid]="!!error(form.controls.code, 'Code')"
            aria-describedby="mfa-code-error"
          />
          @if (error(form.controls.code, 'Code'); as message) {
            <p class="field__error" id="mfa-code-error">{{ message }}</p>
          }
        </div>
      }

      <button class="btn btn--primary btn--block" type="submit" [disabled]="submitting()">
        {{ submitting() ? 'Checking…' : 'Verify and sign in' }}
      </button>

      <button type="button" class="mfa__switch" (click)="toggleRecovery()">
        {{ useRecoveryCode() ? 'Use the authenticator app instead' : 'Lost your phone? Use a recovery code' }}
      </button>
    </form>
  `,
  styles: `
    :host { display: block; }
    .mfa { display: grid; gap: var(--space-3); }
    .mfa .alert { margin: 0; }
    .mfa__input {
      height: 52px;
      font-family: var(--font-mono);
      font-size: var(--fs-lg);
      letter-spacing: 0.25em;
      text-align: center;
    }
    .mfa__input--recovery { letter-spacing: 0.12em; text-transform: uppercase; }
    .mfa__switch {
      justify-self: center;
      padding: var(--space-1) var(--space-2);
      border: 0;
      background: none;
      color: var(--text-secondary);
      font: inherit;
      font-size: var(--fs-sm);
      text-decoration: underline;
      text-underline-offset: 3px;
      cursor: pointer;
    }
    .mfa__switch:hover { color: var(--text-primary); }
  `,
})
export class MfaCodeForm {
  private readonly auth = inject(AuthService);

  readonly signedIn = output<CurrentUser>();
  readonly expired = output<string>();

  protected readonly useRecoveryCode = signal(false);
  protected readonly submitting = signal(false);
  protected readonly formError = signal<string | null>(null);
  protected readonly error = controlError;

  protected readonly form = inject(NonNullableFormBuilder).group({
    code: ['', [Validators.required, Validators.pattern(OTP_CODE_PATTERN)]],
    recoveryCode: [{ value: '', disabled: true }, [Validators.required, Validators.pattern(RECOVERY_CODE_PATTERN)]],
  });

  protected toggleRecovery(): void {
    const recovery = !this.useRecoveryCode();
    this.useRecoveryCode.set(recovery);
    this.formError.set(null);
    const { code, recoveryCode } = this.form.controls;
    (recovery ? code : recoveryCode).disable();
    (recovery ? recoveryCode : code).enable();
    (recovery ? recoveryCode : code).reset('');
  }

  protected submit(): void {
    this.formError.set(null);
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }

    this.submitting.set(true);
    const request = this.useRecoveryCode()
      ? { recoveryCode: this.form.controls.recoveryCode.value }
      : { code: this.form.controls.code.value };

    this.auth.verifyMfa(request).subscribe({
      next: (user) => this.signedIn.emit(user),
      error: (error: unknown) => {
        this.submitting.set(false);
        const apiError = toApiError(error);
        if (apiError.status === 401) {
          this.expired.emit('Your sign-in step timed out. Enter your password again.');
          return;
        }
        const unmatched = applyServerErrors(this.form, apiError.fieldErrors);
        if (unmatched.length || !Object.keys(apiError.fieldErrors).length) {
          // e.g. 423 "Too many failed attempts. Try again in 15 minutes."
          this.formError.set(unmatched.length ? unmatched.join(' ') : apiError.message);
        }
      },
    });
  }
}
