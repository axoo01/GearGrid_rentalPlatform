import { InjectionToken, inject } from '@angular/core';
import { environment } from '../../../environments/environment';

/**
 * Settings read at startup from `/config.json`, so one production build can be deployed to any environment:
 * the host writes `{ "apiBaseUrl": "https://api.example.com/api" }` next to index.html.
 * When the file is missing, the build's `environment.apiBaseUrl` is used: the local API in development, and
 * `/api` on the app's own address in production.
 */
export interface RuntimeConfig {
  apiBaseUrl?: string;
}

export const RUNTIME_CONFIG = new InjectionToken<RuntimeConfig>('RUNTIME_CONFIG', {
  providedIn: 'root',
  factory: () => ({}),
});

/** Fetches `/config.json`; any failure (404, bad JSON, offline) falls back to the build settings. */
export async function loadRuntimeConfig(fetchFn: typeof fetch = fetch): Promise<RuntimeConfig> {
  try {
    const response = await fetchFn('config.json', { cache: 'no-store' });
    if (!response.ok) {
      return {};
    }
    const config = (await response.json()) as RuntimeConfig;
    return typeof config?.apiBaseUrl === 'string' && /^https?:\/\//.test(config.apiBaseUrl) ? config : {};
  } catch {
    return {};
  }
}

/** Absolute form of an API address: "/api" becomes `https://<this site>/api`. No trailing slash. */
export function resolveApiBaseUrl(apiBaseUrl: string, siteOrigin = location.origin): string {
  return new URL(apiBaseUrl, siteOrigin).href.replace(/\/+$/, '');
}

/** Base URL of the GearGrid API, e.g. `http://localhost:5249/api` (no trailing slash). */
export const API_BASE_URL = new InjectionToken<string>('API_BASE_URL', {
  providedIn: 'root',
  factory: () => resolveApiBaseUrl(inject(RUNTIME_CONFIG).apiBaseUrl ?? environment.apiBaseUrl),
});

/** Origin of the API server (used for static files such as `/images/equipment/...`). */
export const API_ORIGIN = new InjectionToken<string>('API_ORIGIN', {
  providedIn: 'root',
  factory: () => new URL(inject(API_BASE_URL)).origin,
});
