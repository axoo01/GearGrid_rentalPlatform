import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { API_BASE_URL } from '../config/api.config';
import { PagedResult } from '../http/paged-result';
import {
  Company,
  CompanyUpsertRequest,
  EquipmentUpsert,
  ProviderEquipment,
  ProviderOrder,
  ProviderOrderTab,
} from './provider.models';

/**
 * Provider endpoints (`/api/provider`, Provider role only).
 * Equipment returns 404 until a company profile exists; equipment and orders return 409 until the
 * company is approved.
 */
@Injectable({ providedIn: 'root' })
export class ProviderService {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = `${inject(API_BASE_URL)}/provider`;

  // Company profile

  /** GET /api/provider/company; 404 means no profile yet. */
  getCompany(): Observable<Company> {
    return this.http.get<Company>(`${this.baseUrl}/company`);
  }

  /** POST /api/provider/company: creates (201) or updates (200). Editing a Rejected profile resubmits it. */
  saveCompany(request: CompanyUpsertRequest): Observable<Company> {
    return this.http.post<Company>(`${this.baseUrl}/company`, request);
  }

  // Equipment

  getEquipment(): Observable<ProviderEquipment[]> {
    return this.http.get<ProviderEquipment[]>(`${this.baseUrl}/equipment`);
  }

  getEquipmentById(id: number): Observable<ProviderEquipment> {
    return this.http.get<ProviderEquipment>(`${this.baseUrl}/equipment/${id}`);
  }

  /** POST multipart/form-data; the optional image is uploaded in the same request. */
  createEquipment(item: EquipmentUpsert): Observable<ProviderEquipment> {
    return this.http.post<ProviderEquipment>(`${this.baseUrl}/equipment`, toFormData(item));
  }

  /** PUT multipart/form-data; a new image replaces the current one, no image keeps it. */
  updateEquipment(id: number, item: EquipmentUpsert): Observable<ProviderEquipment> {
    return this.http.put<ProviderEquipment>(`${this.baseUrl}/equipment/${id}`, toFormData(item));
  }

  /** 409 if the item has any orders (set it to Maintenance instead). */
  deleteEquipment(id: number): Observable<void> {
    return this.http.delete<void>(`${this.baseUrl}/equipment/${id}`);
  }

  // Orders

  getOrders(tab: ProviderOrderTab = 'pending', page = 1, pageSize = 10): Observable<PagedResult<ProviderOrder>> {
    const params = new HttpParams().set('status', tab).set('page', page).set('pageSize', pageSize);
    return this.http.get<PagedResult<ProviderOrder>>(`${this.baseUrl}/orders`, { params });
  }

  /** Optional note for the renter (e.g. pick-up instructions). An empty note sends no body. */
  approveOrder(id: number, notes?: string | null): Observable<ProviderOrder> {
    const body = notes?.trim() ? { notes: notes.trim() } : null;
    return this.http.post<ProviderOrder>(`${this.baseUrl}/orders/${id}/approve`, body);
  }

  /** The reason is required by the API and shown to the renter. */
  rejectOrder(id: number, notes: string): Observable<ProviderOrder> {
    return this.http.post<ProviderOrder>(`${this.baseUrl}/orders/${id}/reject`, { notes: notes.trim() });
  }

  /** Approved to Active (equipment handed over). */
  activateOrder(id: number): Observable<ProviderOrder> {
    return this.http.post<ProviderOrder>(`${this.baseUrl}/orders/${id}/activate`, null);
  }

  /** Active to Completed (equipment returned). */
  completeOrder(id: number): Observable<ProviderOrder> {
    return this.http.post<ProviderOrder>(`${this.baseUrl}/orders/${id}/complete`, null);
  }
}

/** Multipart body using the API's field names (bound case-insensitively by ASP.NET Core). */
export function toFormData(item: EquipmentUpsert): FormData {
  const form = new FormData();
  form.set('categoryId', String(item.categoryId));
  form.set('name', item.name.trim());
  form.set('serialOrAssetCode', item.serialOrAssetCode.trim());
  form.set('description', item.description.trim());
  form.set('dailyRate', String(item.dailyRate));
  form.set('securityDeposit', String(item.securityDeposit));
  form.set('totalQuantity', String(item.totalQuantity));
  if (item.status) {
    form.set('status', item.status);
  }
  if (item.specificTerms?.trim()) {
    form.set('specificTerms', item.specificTerms.trim());
  }
  if (item.image) {
    form.set('image', item.image, item.image.name);
  }
  return form;
}
