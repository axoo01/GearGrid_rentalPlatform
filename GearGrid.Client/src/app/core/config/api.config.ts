import { InjectionToken } from '@angular/core';
import { environment } from '../../../environments/environment';

/** Base URL of the GearGrid API, e.g. `http://localhost:5249/api` (no trailing slash). */
export const API_BASE_URL = new InjectionToken<string>('API_BASE_URL', {
  providedIn: 'root',
  factory: () => environment.apiBaseUrl.replace(/\/+$/, ''),
});

/** Origin of the API server (used for static files such as `/images/equipment/...`). */
export const API_ORIGIN = new InjectionToken<string>('API_ORIGIN', {
  providedIn: 'root',
  factory: () => new URL(environment.apiBaseUrl).origin,
});
