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
}

/** GET /api/auth/me */
export interface CurrentUser {
  userId: number;
  fullName: string;
  email: string;
  role: UserRole;
}
