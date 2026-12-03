import { Component, OnInit, inject, input, signal } from '@angular/core';
import {
  AbstractControl,
  NonNullableFormBuilder,
  ReactiveFormsModule,
  ValidationErrors,
  ValidatorFn,
  Validators,
} from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { RegistrableRole } from '../../../core/auth/auth.models';
import { AuthService } from '../../../core/auth/auth.service';
import { applyServerErrors, controlError } from '../../../core/forms/form-errors';
import { toApiError } from '../../../core/http/problem-details';

/** Mirrors the API's [Phone] check closely enough to catch typos before submitting. */
const PHONE_PATTERN = /^\+?[0-9\s\-().]{7,20}$/;

/** Group validator: flags `confirmPassword` with `passwordMismatch` when it doesn't match `password`. */
const passwordsMatch: ValidatorFn = (group: AbstractControl): ValidationErrors | null => {
  const password = group.get('password');
  const confirm = group.get('confirmPassword');
  if (!password || !confirm) {
    return null;
  }

  const otherErrors = { ...(confirm.errors ?? {}) };
  delete otherErrors['passwordMismatch'];
  const mismatch = !!confirm.value && confirm.value !== password.value;
  const next = mismatch ? { ...otherErrors, passwordMismatch: true } : otherErrors;
  confirm.setErrors(Object.keys(next).length ? next : null, { emitEvent: false });
  return mismatch ? { passwordMismatch: true } : null;
};

interface RoleOption {
  value: RegistrableRole;
  title: string;
  caption: string;
}

@Component({
  selector: 'app-register',
  imports: [ReactiveFormsModule, RouterLink],
  templateUrl: './register.html',
  styleUrl: '../auth-card.scss',
})
export class Register implements OnInit {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  /** Bound from query parameters: `?returnUrl=` and an optional `?role=Provider` preselection. */
  readonly returnUrl = input<string>();
  readonly role = input<string>();

  /** Only Renter and Provider can self-register; Admin accounts are seeded. */
  protected readonly roleOptions: RoleOption[] = [
    { value: 'Renter', title: 'Rent equipment', caption: 'Book gear for events' },
    { value: 'Provider', title: 'List my equipment', caption: 'Rent out your gear' },
  ];

  protected readonly form = inject(NonNullableFormBuilder).group(
    {
      role: ['Renter' as RegistrableRole, [Validators.required]],
      fullName: ['', [Validators.required, Validators.maxLength(100)]],
      email: ['', [Validators.required, Validators.email, Validators.maxLength(150)]],
      phoneNumber: ['', [Validators.required, Validators.maxLength(20), Validators.pattern(PHONE_PATTERN)]],
      password: ['', [Validators.required, Validators.minLength(6), Validators.maxLength(100)]],
      confirmPassword: ['', [Validators.required]],
    },
    { validators: passwordsMatch },
  );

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
        next: (user) => void this.router.navigateByUrl(this.auth.redirectUrlFor(user.role, this.returnUrl())),
        error: (error: unknown) => {
          const apiError = toApiError(error);
          const unmatched = applyServerErrors(this.form, apiError.fieldErrors);
          this.formError.set(unmatched.length ? unmatched.join(' ') : apiError.message);
          this.submitting.set(false);
        },
      });
  }
}
