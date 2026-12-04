import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { TEST_API } from '../../testing/auth-testing';
import { AdminService } from './admin.service';

describe('AdminService', () => {
  let service: AdminService;
  let backend: HttpTestingController;
  const base = `${TEST_API}/admin`;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    service = TestBed.inject(AdminService);
    backend = TestBed.inject(HttpTestingController);
  });

  afterEach(() => backend.verify());

  it('reads platform stats', () => {
    service.getStats().subscribe();
    expect(backend.expectOne(`${base}/stats`).request.method).toBe('GET');
  });

  it('creates, updates and deletes categories with trimmed bodies', () => {
    service.getCategories().subscribe();
    backend.expectOne(`${base}/categories`).flush([]);

    service.createCategory({ categoryName: ' Tents ', description: '   ' }).subscribe();
    const create = backend.expectOne(`${base}/categories`);
    expect(create.request.method).toBe('POST');
    expect(create.request.body).toEqual({ categoryName: 'Tents', description: null });

    service.updateCategory(4, { categoryName: 'Tents', description: ' Marquees ' }).subscribe();
    const update = backend.expectOne(`${base}/categories/4`);
    expect(update.request.method).toBe('PUT');
    expect(update.request.body).toEqual({ categoryName: 'Tents', description: 'Marquees' });

    service.deleteCategory(4).subscribe();
    expect(backend.expectOne(`${base}/categories/4`).request.method).toBe('DELETE');
  });

  it('pages users with optional role and search', () => {
    service.getUsers().subscribe();
    const all = backend.expectOne((req) => req.url === `${base}/users`);
    expect(all.request.params.keys().sort()).toEqual(['page', 'pageSize']);

    service.getUsers({ role: 'Provider', search: '  eric ', page: 3, pageSize: 10 }).subscribe();
    const filtered = backend.expectOne((req) => req.url === `${base}/users`);
    expect(filtered.request.params.get('role')).toBe('Provider');
    expect(filtered.request.params.get('search')).toBe('eric');
    expect(filtered.request.params.get('page')).toBe('3');
  });

  it('pages companies by status and reviews them (reject reason sent as notes)', () => {
    service.getCompanies('Pending', 2).subscribe();
    const list = backend.expectOne((req) => req.url === `${base}/companies`);
    expect(list.request.params.get('status')).toBe('Pending');
    expect(list.request.params.get('page')).toBe('2');

    service.getCompanies().subscribe();
    expect(backend.expectOne((req) => req.url === `${base}/companies`).request.params.has('status')).toBe(false);

    service.approveCompany(3).subscribe();
    expect(backend.expectOne(`${base}/companies/3/approve`).request.body).toBeNull();
    service.approveCompany(3, ' Welcome ').subscribe();
    expect(backend.expectOne(`${base}/companies/3/approve`).request.body).toEqual({ notes: 'Welcome' });
    service.rejectCompany(3, ' Registration number does not match ').subscribe();
    expect(backend.expectOne(`${base}/companies/3/reject`).request.body).toEqual({
      notes: 'Registration number does not match',
    });
  });

  it('pages all orders with an optional status', () => {
    service.getOrders('Expired', 1, 10).subscribe();
    const request = backend.expectOne((req) => req.url === `${base}/orders`);
    expect(request.request.params.get('status')).toBe('Expired');
    expect(request.request.params.get('pageSize')).toBe('10');
  });
});
