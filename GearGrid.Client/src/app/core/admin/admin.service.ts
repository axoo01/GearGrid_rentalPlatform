import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { OrderStatus } from '../booking/booking.models';
import { API_BASE_URL } from '../config/api.config';
import { PagedResult } from '../http/paged-result';
import { VerificationStatus } from '../provider/provider.models';
import { AdminCategory, AdminCompany, AdminOrder, AdminStats, AdminUser, AdminUserQuery, CategoryRequest } from './admin.models';

/** Admin endpoints (`/api/admin`, Admin role only). */
@Injectable({ providedIn: 'root' })
export class AdminService {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = `${inject(API_BASE_URL)}/admin`;

  /** GET /api/admin/stats: platform-wide totals. */
  getStats(): Observable<AdminStats> {
    return this.http.get<AdminStats>(`${this.baseUrl}/stats`);
  }

  // Categories

  getCategories(): Observable<AdminCategory[]> {
    return this.http.get<AdminCategory[]>(`${this.baseUrl}/categories`);
  }

  /** 201; 409 if the name is already taken. */
  createCategory(request: CategoryRequest): Observable<AdminCategory> {
    return this.http.post<AdminCategory>(`${this.baseUrl}/categories`, toCategoryBody(request));
  }

  /** 409 if another category already has the name. */
  updateCategory(id: number, request: CategoryRequest): Observable<AdminCategory> {
    return this.http.put<AdminCategory>(`${this.baseUrl}/categories/${id}`, toCategoryBody(request));
  }

  /** 204; 409 while equipment is still assigned to the category. */
  deleteCategory(id: number): Observable<void> {
    return this.http.delete<void>(`${this.baseUrl}/categories/${id}`);
  }

  // Users

  /** `role` filters by Renter/Provider/Admin; `search` matches name or email. */
  getUsers(query: AdminUserQuery = {}): Observable<PagedResult<AdminUser>> {
    let params = new HttpParams().set('page', query.page ?? 1).set('pageSize', query.pageSize ?? 10);
    if (query.role) {
      params = params.set('role', query.role);
    }
    if (query.search?.trim()) {
      params = params.set('search', query.search.trim());
    }
    return this.http.get<PagedResult<AdminUser>>(`${this.baseUrl}/users`, { params });
  }

  /**
   * Lost or replaced phone: turns the user's two-step verification off, deletes their recovery codes and
   * signs them out everywhere. Admins and Providers set it up again at their next sign-in.
   */
  resetUserMfa(userId: number): Observable<void> {
    return this.http.post<void>(`${this.baseUrl}/users/${userId}/mfa/reset`, null);
  }

  // Companies

  /** No status = all companies; `Pending` is the approval queue. */
  getCompanies(status: VerificationStatus | null = null, page = 1, pageSize = 10): Observable<PagedResult<AdminCompany>> {
    let params = new HttpParams().set('page', page).set('pageSize', pageSize);
    if (status) {
      params = params.set('status', status);
    }
    return this.http.get<PagedResult<AdminCompany>>(`${this.baseUrl}/companies`, { params });
  }

  /** Optional note for the provider; an empty note sends no body. 409 if no longer Pending. */
  approveCompany(id: number, notes?: string | null): Observable<AdminCompany> {
    const body = notes?.trim() ? { notes: notes.trim() } : null;
    return this.http.post<AdminCompany>(`${this.baseUrl}/companies/${id}/approve`, body);
  }

  /** The reason (`notes`) is required and shown to the provider as `adminNotes`. */
  rejectCompany(id: number, notes: string): Observable<AdminCompany> {
    return this.http.post<AdminCompany>(`${this.baseUrl}/companies/${id}/reject`, { notes: notes.trim() });
  }

  // Orders

  /** No status = all orders, newest first. */
  getOrders(status: OrderStatus | null = null, page = 1, pageSize = 10): Observable<PagedResult<AdminOrder>> {
    let params = new HttpParams().set('page', page).set('pageSize', pageSize);
    if (status) {
      params = params.set('status', status);
    }
    return this.http.get<PagedResult<AdminOrder>>(`${this.baseUrl}/orders`, { params });
  }
}

function toCategoryBody(request: CategoryRequest): CategoryRequest {
  return {
    categoryName: request.categoryName.trim(),
    description: request.description?.trim() || null,
  };
}
