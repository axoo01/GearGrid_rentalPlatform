import { HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { API_BASE_URL } from '../config/api.config';
import { TokenStorage } from '../auth/token-storage';

/** Attaches `Authorization: Bearer <jwt>` to requests aimed at the GearGrid API only. */
export const authTokenInterceptor: HttpInterceptorFn = (request, next) => {
  const apiBaseUrl = inject(API_BASE_URL);
  const token = inject(TokenStorage).get();

  if (!token || !request.url.startsWith(apiBaseUrl) || request.headers.has('Authorization')) {
    return next(request);
  }

  return next(request.clone({ setHeaders: { Authorization: `Bearer ${token}` } }));
};
