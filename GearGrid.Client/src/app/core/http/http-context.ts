import { HttpContextToken } from '@angular/common/http';

/** Set to true on a request whose 401 should NOT redirect to /login (e.g. the startup session check). */
export const SKIP_AUTH_REDIRECT = new HttpContextToken<boolean>(() => false);
