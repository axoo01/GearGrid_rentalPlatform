import { AuthResponse, UserRole } from '../core/auth/auth.models';

export const TEST_API = 'http://localhost:5249/api';

/** A fake successful AuthResponse whose token expires in one hour. */
export function authResponse(role: UserRole = 'Renter', overrides: Partial<AuthResponse> = {}): AuthResponse {
  return {
    token: `token-${role.toLowerCase()}`,
    userId: 7,
    fullName: 'Aline Uwase',
    email: 'aline@geargrid.test',
    role,
    expiresAt: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
    ...overrides,
  };
}

/** Seeds localStorage with a saved session, as if the user had logged in on a previous visit. */
export function seedSession(role: UserRole = 'Renter', expiresInMs = 60 * 60 * 1000): void {
  const response = authResponse(role);
  localStorage.setItem(
    'gg.auth.session',
    JSON.stringify({
      token: response.token,
      expiresAt: new Date(Date.now() + expiresInMs).toISOString(),
      user: { userId: response.userId, fullName: response.fullName, email: response.email, role },
    }),
  );
}
