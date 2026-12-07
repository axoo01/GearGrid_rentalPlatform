/** Six digits, optionally typed as "123 456" or "123-456" (the API accepts both). */
export const OTP_CODE_PATTERN = /^\s*\d{3}[\s-]?\d{3}\s*$/;

/** Recovery codes look like "K7PQ2-XM4DT"; case, spaces and dashes don't matter. */
export const RECOVERY_CODE_PATTERN = /^\s*[A-Za-z0-9]{5}[\s-]?[A-Za-z0-9]{5}\s*$/;
