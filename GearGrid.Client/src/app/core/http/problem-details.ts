import { HttpErrorResponse } from '@angular/common/http';

/** RFC 7807 body returned by the API for every error (see ARCHITECTURE.md › API Conventions). */
export interface ProblemDetails {
  type?: string;
  title?: string;
  status?: number;
  detail?: string;
  traceId?: string;
  /** Present on 400 validation failures; keys are camelCase field names. */
  errors?: Record<string, string[]>;
}

export interface ApiError {
  status: number;
  /** Message to show the user. */
  message: string;
  /** Field-level messages keyed by camelCase field name (matches form control names). */
  fieldErrors: Record<string, string>;
}

const FALLBACK_MESSAGES: Record<number, string> = {
  0: "Can't reach the GearGrid server. Check your connection and try again.",
  401: 'Please log in to continue.',
  403: "You don't have access to that.",
  404: "We couldn't find what you were looking for.",
  409: 'That action conflicts with the current state. Refresh and try again.',
  500: 'Something went wrong on our side. Please try again.',
};

/** Normalizes any HttpClient error into a user-facing message plus field errors. */
export function toApiError(error: unknown): ApiError {
  if (!(error instanceof HttpErrorResponse)) {
    return { status: -1, message: FALLBACK_MESSAGES[500], fieldErrors: {} };
  }

  const problem: ProblemDetails | null =
    error.error && typeof error.error === 'object' ? (error.error as ProblemDetails) : null;

  const fieldErrors: Record<string, string> = {};
  for (const [field, messages] of Object.entries(problem?.errors ?? {})) {
    if (messages?.length) {
      fieldErrors[field] = messages[0];
    }
  }

  const hasFieldErrors = Object.keys(fieldErrors).length > 0;
  const message =
    problem?.detail ??
    (hasFieldErrors ? 'Please fix the highlighted fields.' : undefined) ??
    FALLBACK_MESSAGES[error.status] ??
    (error.status >= 500 ? FALLBACK_MESSAGES[500] : problem?.title) ??
    FALLBACK_MESSAGES[500];

  return { status: error.status, message, fieldErrors };
}
