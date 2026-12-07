import { AuthResponse, LoginResponse, UserRole } from '../core/auth/auth.models';

export const TEST_API = 'http://localhost:5249/api';

/** A login/register response that signs straight in. */
export function signedIn(role: UserRole = 'Renter', overrides: Partial<AuthResponse> = {}): LoginResponse {
  return { status: 'Authenticated', auth: authResponse(role, overrides), mfaToken: null, mfaTokenExpiresAt: null };
}

/** A login/register response that continues to the code step (`MfaRequired`) or setup (`MfaSetupRequired`). */
export function mfaStep(status: 'MfaRequired' | 'MfaSetupRequired' = 'MfaRequired'): LoginResponse {
  return {
    status,
    auth: null,
    mfaToken: status === 'MfaRequired' ? 'mfa-login-token' : 'mfa-setup-token',
    mfaTokenExpiresAt: new Date(Date.now() + 5 * 60 * 1000).toISOString(),
  };
}

export const TEST_RECOVERY_CODES = ['AAAAA-BBBBB', 'CCCCC-DDDDD', 'EEEEE-FFFFF', 'GGGGG-HHHHH', 'JJJJJ-KKKKK',
  'LLLLL-MMMMM', 'NNNNN-PPPPP', 'QQQQQ-RRRRR', 'SSSSS-TTTTT', 'UUUUU-VVVVV'];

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
