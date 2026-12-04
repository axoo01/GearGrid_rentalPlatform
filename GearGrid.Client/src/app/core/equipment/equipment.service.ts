import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, shareReplay } from 'rxjs';
import { API_BASE_URL, API_ORIGIN } from '../config/api.config';
import { PagedResult } from '../http/paged-result';
import { Category, DateRange, EquipmentDetail, EquipmentListItem, EquipmentQuery } from './equipment.models';

/** Public catalog endpoints (`/api/equipment`). No authentication required. */
@Injectable({ providedIn: 'root' })
export class EquipmentService {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = `${inject(API_BASE_URL)}/equipment`;
  private readonly apiOrigin = inject(API_ORIGIN);

  // Categories and cities rarely change during a visit; share one request per app session.
  private categories$?: Observable<Category[]>;
  private cities$?: Observable<string[]>;

  /** GET /api/equipment → PagedResult. Only defined, non-empty values are sent. */
  search(query: EquipmentQuery = {}): Observable<PagedResult<EquipmentListItem>> {
    return this.http.get<PagedResult<EquipmentListItem>>(this.baseUrl, { params: toParams(query) });
  }

  /** GET /api/equipment/categories */
  getCategories(): Observable<Category[]> {
    return (this.categories$ ??= this.http.get<Category[]>(`${this.baseUrl}/categories`).pipe(shareReplay(1)));
  }

  /** GET /api/equipment/cities — sorted, distinct cities with bookable equipment. */
  getCities(): Observable<string[]> {
    return (this.cities$ ??= this.http.get<string[]>(`${this.baseUrl}/cities`).pipe(shareReplay(1)));
  }

  /** GET /api/equipment/{id}; with a range, availableQuantity is for that rental period. */
  getById(id: number, range?: DateRange): Observable<EquipmentDetail> {
    const params = range ? new HttpParams().set('startDate', range.startDate).set('endDate', range.endDate) : undefined;
    return this.http.get<EquipmentDetail>(`${this.baseUrl}/${id}`, { params });
  }

  /** Absolute URL for an API-served image path, or null. */
  imageSrc(imageUrl: string | null | undefined): string | null {
    if (!imageUrl) {
      return null;
    }
    return /^https?:\/\//i.test(imageUrl) ? imageUrl : `${this.apiOrigin}${imageUrl.startsWith('/') ? '' : '/'}${imageUrl}`;
  }
}

function toParams(query: EquipmentQuery): HttpParams {
  let params = new HttpParams();
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null || value === '') {
      continue;
    }
    params = params.set(key, String(value));
  }
  return params;
}
