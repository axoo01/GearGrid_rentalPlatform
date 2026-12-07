// Mirrors GearGrid.Api/DTOs/Auth/AuthDtos.cs (camelCase JSON).

export type UserRole = 'Renter' | 'Provider' | 'Admin';

/** Roles a visitor may choose when registering (Admin accounts are seeded, never self-registered). */
export type RegistrableRole = Exclude<UserRole, 'Admin'>;

export interface RegisterRequest {
  fullName: string;
  email: string;
  phoneNumber: string;
  password: string;
  role: RegistrableRole;
}

export interface LoginRequest {
  email: string;
  password: string;
}

export interface AuthResponse {
  token: string;
  userId: number;
  fullName: string;
  email: string;
  role: UserRole;
  /** UTC ISO timestamp ending in "Z". */
  expiresAt: string;
  twoFactorEnabled?: boolean;
}

/**
 * What a correct password leads to: a session (`Authenticated`), the authenticator-code step
 * (`MfaRequired`), or first-time authenticator setup for Admin/Provider (`MfaSetupRequired`).
 */
export type LoginStatus = 'Authenticated' | 'MfaRequired' | 'MfaSetupRequired';

/** POST /api/auth/login and /register. `auth` is set when Authenticated; `mfaToken` for the MFA steps. */
export interface LoginResponse {
  status: LoginStatus;
  auth: AuthResponse | null;
  /** Short-lived token that only the MFA endpoints accept. Kept in memory, never in storage. */
  mfaToken: string | null;
  mfaTokenExpiresAt: string | null;
}

/** POST /api/auth/mfa/verify: a 6-digit code, or one recovery code instead. */
export interface MfaVerifyRequest {
  code?: string;
  recoveryCode?: string;
}

/** POST /api/auth/mfa/setup */
export interface MfaSetupResponse {
  /** PNG data URI for an <img>. */
  qrCodeDataUri: string;
  /** The secret in groups of four, for typing into the app by hand. */
  manualEntryKey: string;
  otpAuthUri: string;
}

/** POST /api/auth/mfa/enable */
export interface MfaEnabledResponse {
  /** Shown once; only hashes are stored. */
  recoveryCodes: string[];
  auth: AuthResponse;
}

/** POST /api/auth/mfa/recovery-codes */
export interface RecoveryCodesResponse {
  recoveryCodes: string[];
}

/** GET /api/auth/me. The two-step fields are only on /me, not in the saved session snapshot. */
export interface CurrentUser {
  userId: number;
  fullName: string;
  email: string;
  role: UserRole;
  twoFactorEnabled?: boolean;
  /** True for Admin and Provider: they can't turn two-step verification off. */
  twoFactorRequired?: boolean;
  recoveryCodesLeft?: number;
}
