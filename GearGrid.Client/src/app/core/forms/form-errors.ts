import { AbstractControl, FormGroup } from '@angular/forms';

/**
 * Puts API field errors (camelCase keys from ProblemDetails `errors`) onto matching form controls as
 * a `server` error. Returns messages for fields the form doesn't have, so they can be shown globally.
 */
export function applyServerErrors(form: FormGroup, fieldErrors: Record<string, string>): string[] {
  const unmatched: string[] = [];
  for (const [field, message] of Object.entries(fieldErrors)) {
    const control = form.get(field);
    if (control) {
      control.setErrors({ ...(control.errors ?? {}), server: message });
      control.markAsTouched();
    } else {
      unmatched.push(message);
    }
  }
  return unmatched;
}

/** First human-readable error for a control, once the user has interacted with it (or submitted). */
export function controlError(control: AbstractControl | null, label: string): string | null {
  if (!control || !control.errors || !(control.touched || control.dirty)) {
    return null;
  }

  const errors = control.errors;
  if (errors['server']) return errors['server'] as string;
  if (errors['required']) return `${label} is required.`;
  if (errors['email']) return 'Enter a valid email address.';
  if (errors['minlength']) return `${label} must be at least ${errors['minlength'].requiredLength} characters.`;
  if (errors['maxlength']) return `${label} must be at most ${errors['maxlength'].requiredLength} characters.`;
  if (errors['pattern']) return `Enter a valid ${label.toLowerCase()}.`;
  if (errors['passwordMismatch']) return 'Passwords do not match.';
  return `${label} is invalid.`;
}
