import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { API_BASE_URL } from '../config/api.config';
import { PagedResult } from '../http/paged-result';
import { BookingOrder, BookingSummary, BookingTab, QuoteRequest, QuoteResponse } from './booking.models';

/** Renter booking endpoints (`/api/bookings`, Renter role only). */
@Injectable({ providedIn: 'root' })
export class BookingService {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = `${inject(API_BASE_URL)}/bookings`;

  /** POST /api/bookings/quote → price breakdown, agreement text and a 30-minute snapshot token. */
  quote(request: QuoteRequest): Observable<QuoteResponse> {
    return this.http.post<QuoteResponse>(`${this.baseUrl}/quote`, request);
  }

  /** POST /api/bookings → 201 with the new Pending order (30-minute hold). */
  create(snapshotToken: string, acceptTerms: boolean): Observable<BookingOrder> {
    return this.http.post<BookingOrder>(this.baseUrl, { snapshotToken, acceptTerms });
  }

  /** GET /api/bookings/my — newest first; `all` sends no status filter. */
  getMine(tab: BookingTab = 'all', page = 1, pageSize = 10): Observable<PagedResult<BookingOrder>> {
    let params = new HttpParams().set('page', page).set('pageSize', pageSize);
    if (tab !== 'all') {
      params = params.set('status', tab);
    }
    return this.http.get<PagedResult<BookingOrder>>(`${this.baseUrl}/my`, { params });
  }

  /** GET /api/bookings/my/summary — totals across all orders plus the next upcoming rental. */
  getSummary(): Observable<BookingSummary> {
    return this.http.get<BookingSummary>(`${this.baseUrl}/my/summary`);
  }

  /** GET /api/bookings/{id} — 404 if it doesn't exist or isn't the current renter's. */
  getById(id: number): Observable<BookingOrder> {
    return this.http.get<BookingOrder>(`${this.baseUrl}/${id}`);
  }

  /** POST /api/bookings/{id}/cancel — 204; 409 unless the order is still Pending. */
  cancel(id: number): Observable<void> {
    return this.http.post<void>(`${this.baseUrl}/${id}/cancel`, null);
  }
}
