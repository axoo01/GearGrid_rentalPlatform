import { Component, OnInit, inject, input, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { RegistrableRole } from '../../../core/auth/auth.models';
import { AuthService } from '../../../core/auth/auth.service';
import { applyServerErrors, controlError } from '../../../core/forms/form-errors';
import { PHONE_PATTERN } from '../../../core/forms/patterns';
import { toApiError } from '../../../core/http/problem-details';
import { MfaSetup } from '../../../shared/mfa/mfa-setup';

interface RoleOption {
  value: RegistrableRole;
  title: string;
}

/** Compact sign-up form, shown inside the auth modal. */
@Component({
  selector: 'app-register',
  imports: [ReactiveFormsModule, RouterLink, MfaSetup],
  templateUrl: './register.html',
  styleUrl: '../auth-card.scss',
})
export class Register implements OnInit {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  /** Passed down by the auth modal from `?returnUrl=` and an optional `?role=Provider` preselection. */
  readonly returnUrl = input<string>();
  readonly role = input<string>();

  /** Only Renter and Provider can self-register; Admin accounts are seeded. */
  protected readonly roleOptions: RoleOption[] = [
    { value: 'Renter', title: 'Rent gear' },
    { value: 'Provider', title: 'List my gear' },
  ];

  /** Mirrors RegisterRequest. No confirm-password field: the Show toggle lets people check what they typed. */
  protected readonly form = inject(NonNullableFormBuilder).group({
    role: ['Renter' as RegistrableRole, [Validators.required]],
    fullName: ['', [Validators.required, Validators.maxLength(100)]],
    email: ['', [Validators.required, Validators.email, Validators.maxLength(150)]],
    phoneNumber: ['', [Validators.required, Validators.maxLength(20), Validators.pattern(PHONE_PATTERN)]],
    password: ['', [Validators.required, Validators.minLength(8), Validators.maxLength(100)]],
  });

  /** Providers continue straight into authenticator setup after creating the account. */
  protected readonly settingUpMfa = signal(false);
  protected readonly submitting = signal(false);
  protected readonly formError = signal<string | null>(null);
  protected readonly showPassword = signal(false);
  protected readonly error = controlError;

  ngOnInit(): void {
    if (this.role() === 'Provider') {
      this.form.controls.role.setValue('Provider');
    }
  }

  protected submit(): void {
    this.formError.set(null);
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }

    const { role, fullName, email, phoneNumber, password } = this.form.getRawValue();
    this.submitting.set(true);
    this.auth
      .register({ role, fullName: fullName.trim(), email: email.trim(), phoneNumber: phoneNumber.trim(), password })
      .subscribe({
        next: (result) => {
          this.submitting.set(false);
          if (result.kind === 'signed-in') {
            void this.router.navigateByUrl(this.auth.redirectUrlFor(result.user.role, this.returnUrl()));
          } else {
            this.settingUpMfa.set(true);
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

  protected finishSetup(): void {
    const user = this.auth.currentUser();
    if (user) {
      void this.router.navigateByUrl(this.auth.redirectUrlFor(user.role, this.returnUrl()));
    }
  }

  /** The account exists; if the setup step timed out, the provider finishes setup by logging in. */
  protected setupExpired(message: string): void {
    this.auth.cancelMfa();
    void this.router.navigate(['/login'], { replaceUrl: true, state: { message } });
  }
}
