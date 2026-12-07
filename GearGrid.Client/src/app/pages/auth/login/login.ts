import { Component, inject, input, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { CurrentUser } from '../../../core/auth/auth.models';
import { AuthService } from '../../../core/auth/auth.service';
import { applyServerErrors, controlError } from '../../../core/forms/form-errors';
import { toApiError } from '../../../core/http/problem-details';
import { MfaCodeForm } from '../../../shared/mfa/mfa-code-form';
import { MfaSetup } from '../../../shared/mfa/mfa-setup';

type LoginStep = 'password' | 'code' | 'setup';

/**
 * Compact log-in, shown inside the auth modal. Password first; then, with two-step verification,
 * the authenticator code, or (Admin/Provider without it yet) authenticator setup.
 */
@Component({
  selector: 'app-login',
  imports: [ReactiveFormsModule, RouterLink, MfaCodeForm, MfaSetup],
  templateUrl: './login.html',
  styleUrl: '../auth-card.scss',
})
export class Login {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  /** Passed down by the auth modal from the `?returnUrl=` query parameter. */
  readonly returnUrl = input<string>();

  protected readonly form = inject(NonNullableFormBuilder).group({
    email: ['', [Validators.required, Validators.email, Validators.maxLength(150)]],
    password: ['', [Validators.required, Validators.maxLength(100)]],
  });

  protected readonly step = signal<LoginStep>('password');
  protected readonly submitting = signal(false);
  protected readonly formError = signal<string | null>(null);
  protected readonly showPassword = signal(false);
  protected readonly error = controlError;

  constructor() {
    // A message handed over by another step (e.g. registration's setup timed out).
    const message: unknown = globalThis.history?.state?.message;
    if (typeof message === 'string') {
      this.formError.set(message);
    }
  }

  protected submit(): void {
    this.formError.set(null);
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }

    this.submitting.set(true);
    const { email, password } = this.form.getRawValue();
    this.auth.login({ email: email.trim(), password }).subscribe({
      next: (result) => {
        this.submitting.set(false);
        if (result.kind === 'signed-in') {
          this.finish(result.user);
        } else {
          this.form.controls.password.reset('');
          this.step.set(result.kind === 'mfa-setup' ? 'setup' : 'code');
        }
      },
      error: (error: unknown) => {
        const apiError = toApiError(error);
        const unmatched = applyServerErrors(this.form, apiError.fieldErrors);
        this.formError.set(unmatched.length ? unmatched.join(' ') : apiError.message);
        this.submitting.set(false);
      },
    });
  }

  /** Back to the password step, e.g. after the short sign-in step timed out. */
  protected restart(message: string | null = null): void {
    this.auth.cancelMfa();
    this.step.set('password');
    this.formError.set(message);
  }

  protected finish(user: CurrentUser): void {
    void this.router.navigateByUrl(this.auth.redirectUrlFor(user.role, this.returnUrl()));
  }

  /** After setup the session is active; the user's role decides where they land. */
  protected finishSetup(): void {
    const user = this.auth.currentUser();
    if (user) {
      this.finish(user);
    }
  }
}
