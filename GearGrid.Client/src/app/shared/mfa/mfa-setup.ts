import { Component, OnInit, inject, input, output, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { MfaSetupResponse } from '../../core/auth/auth.models';
import { AuthService } from '../../core/auth/auth.service';
import { applyServerErrors, controlError } from '../../core/forms/form-errors';
import { toApiError } from '../../core/http/problem-details';
import { OTP_CODE_PATTERN } from './otp';
import { RecoveryCodes } from './recovery-codes';

type SetupState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'scan'; setup: MfaSetupResponse }
  | { status: 'codes'; codes: string[] };

/**
 * Adds an authenticator app: scan the QR code (or type the key), confirm with the first code, then save
 * the recovery codes. Used at first sign-in for Admin/Provider and from Security settings for renters.
 * Emits `done` once two-step is on and the new session is active; `expired` if the sign-in step timed out.
 */
@Component({
  selector: 'app-mfa-setup',
  imports: [ReactiveFormsModule, RecoveryCodes],
  template: `
    @let current = state();
    @switch (current.status) {
      @case ('loading') {
        <div class="skeleton setup__skeleton" aria-busy="true" aria-label="Preparing your QR code"></div>
      }
      @case ('error') {
        <div class="alert" role="alert">{{ current.message }}</div>
        <button type="button" class="btn btn--block" (click)="start()">Try again</button>
      }
      @case ('scan') {
        <ol class="setup__steps">
          <li>Install an authenticator app, such as Google Authenticator, Microsoft Authenticator, Authy or 1Password.</li>
          <li>In the app, add an account and scan this QR code.</li>
        </ol>

        <div class="setup__qr">
          <img [src]="current.setup.qrCodeDataUri" alt="QR code to add GearGrid to your authenticator app" />
        </div>

        <details class="setup__manual">
          <summary>Can't scan? Enter a key instead</summary>
          <p>In the app choose "Enter a setup key", use your email as the account name, keep <strong>Time based</strong> selected, and type:</p>
          <code class="setup__key">{{ current.setup.manualEntryKey }}</code>
        </details>

        <p class="setup__offline">The app makes codes on your phone, so it works without internet or mobile signal.</p>

        <form class="setup__form" [formGroup]="form" (ngSubmit)="confirm()" novalidate>
          @if (formError(); as message) {
            <div class="alert" role="alert">{{ message }}</div>
          }
          <div class="field">
            <label class="field__label" for="setup-code">Enter the 6-digit code the app shows</label>
            <input
              class="input otp-input"
              id="setup-code"
              formControlName="code"
              inputmode="numeric"
              autocomplete="one-time-code"
              maxlength="7"
              placeholder="123 456"
              [attr.aria-invalid]="!!error(form.controls.code, 'Code')"
              aria-describedby="setup-code-error"
            />
            @if (error(form.controls.code, 'Code'); as message) {
              <p class="field__error" id="setup-code-error">{{ message }}</p>
            }
          </div>
          <button class="btn btn--primary btn--block" type="submit" [disabled]="submitting()">
            {{ submitting() ? 'Checking…' : 'Turn on two-step verification' }}
          </button>
        </form>
      }
      @case ('codes') {
        <app-recovery-codes [codes]="current.codes" [continueLabel]="continueLabel()" (done)="done.emit()" />
      }
    }
  `,
  styles: `
    :host { display: grid; gap: var(--space-3); }
    .setup__skeleton { min-height: 280px; }
    .setup__steps {
      margin: 0;
      padding-left: var(--space-5);
      color: var(--text-secondary);
      font-size: var(--fs-sm);
      display: grid;
      gap: var(--space-1);
    }
    .setup__qr {
      justify-self: center;
      max-width: 100%;
      padding: var(--space-3);
      border-radius: var(--radius-md);
      background: var(--paper-bg); /* QR codes need a light quiet zone in both themes */
      line-height: 0;
    }
    /* Natural size (crisp squares); only shrinks if the screen is narrower than the image */
    .setup__qr img { display: block; max-width: 100%; height: auto; image-rendering: pixelated; }
    .setup__offline { color: var(--text-tertiary); font-size: var(--fs-xs); }
    .setup__manual { color: var(--text-secondary); font-size: var(--fs-sm); }
    .setup__manual summary { cursor: pointer; color: var(--text-primary); font-weight: var(--fw-medium); }
    .setup__manual p { margin-top: var(--space-2); }
    .setup__key {
      display: block;
      margin-top: var(--space-2);
      padding: var(--space-2) var(--space-3);
      border: 1px solid var(--glass-border);
      border-radius: var(--radius-sm);
      background: var(--glass-bg-thin);
      color: var(--text-primary);
      font-family: var(--font-mono);
      letter-spacing: 0.06em;
      word-break: break-all;
      user-select: all;
    }
    .setup__form { display: grid; gap: var(--space-3); }
    .otp-input { font-family: var(--font-mono); font-size: var(--fs-lg); letter-spacing: 0.2em; text-align: center; }
  `,
})
export class MfaSetup implements OnInit {
  private readonly auth = inject(AuthService);

  readonly continueLabel = input('Continue');
  /** Two-step is on and the new session is active. */
  readonly done = output<void>();
  /** The sign-in step timed out; the caller should ask for the password again. */
  readonly expired = output<string>();

  protected readonly state = signal<SetupState>({ status: 'loading' });
  protected readonly submitting = signal(false);
  protected readonly formError = signal<string | null>(null);
  protected readonly error = controlError;

  protected readonly form = inject(NonNullableFormBuilder).group({
    code: ['', [Validators.required, Validators.pattern(OTP_CODE_PATTERN)]],
  });

  ngOnInit(): void {
    this.start();
  }

  protected start(): void {
    this.state.set({ status: 'loading' });
    this.auth.startMfaSetup().subscribe({
      next: (setup) => this.state.set({ status: 'scan', setup }),
      error: (error: unknown) => {
        const apiError = toApiError(error);
        if (apiError.status === 401) {
          this.expired.emit('Your sign-in step timed out. Enter your password again.');
          return;
        }
        this.state.set({ status: 'error', message: apiError.message });
      },
    });
  }

  protected confirm(): void {
    this.formError.set(null);
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }

    this.submitting.set(true);
    this.auth.enableMfa(this.form.controls.code.value).subscribe({
      next: (codes) => this.state.set({ status: 'codes', codes }),
      error: (error: unknown) => {
        this.submitting.set(false);
        const apiError = toApiError(error);
        if (apiError.status === 401) {
          this.expired.emit('Your sign-in step timed out. Enter your password again.');
          return;
        }
        const unmatched = applyServerErrors(this.form, apiError.fieldErrors);
        if (unmatched.length || !Object.keys(apiError.fieldErrors).length) {
          this.formError.set(unmatched.length ? unmatched.join(' ') : apiError.message);
        }
      },
    });
  }
}
