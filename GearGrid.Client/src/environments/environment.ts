// Production build settings (`ng build`). The deployed API address normally comes from /config.json at runtime
// (see core/config/api.config.ts); this value is only the fallback when that file is missing.
export const environment = {
  production: true,
  apiBaseUrl: 'http://localhost:5249/api',
};
