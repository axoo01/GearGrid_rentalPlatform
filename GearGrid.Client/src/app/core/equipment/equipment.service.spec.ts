import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { TEST_API } from '../../testing/auth-testing';
import { page } from '../../testing/equipment-testing';
import { EquipmentService } from './equipment.service';

describe('EquipmentService', () => {
  let service: EquipmentService;
  let backend: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    service = TestBed.inject(EquipmentService);
    backend = TestBed.inject(HttpTestingController);
  });

  afterEach(() => backend.verify());

  it('sends only defined catalog filters', () => {
    service
      .search({ keyword: 'tent', categoryId: 2, city: '', minPrice: 0, maxPrice: undefined, inStockOnly: false, sort: 'price-asc', page: 2, pageSize: 12 })
      .subscribe();
    const request = backend.expectOne((req) => req.url === `${TEST_API}/equipment`);
    expect(request.request.params.keys().sort()).toEqual(['categoryId', 'inStockOnly', 'keyword', 'minPrice', 'page', 'pageSize', 'sort']);
    expect(request.request.params.get('minPrice')).toBe('0');
    expect(request.request.params.get('inStockOnly')).toBe('false');
    request.flush(page([]));
  });

  it('loads categories and cities once per session', () => {
    service.getCategories().subscribe();
    service.getCategories().subscribe();
    backend.expectOne(`${TEST_API}/equipment/categories`).flush([{ categoryId: 1, categoryName: 'Audio & Lighting' }]);

    service.getCities().subscribe();
    service.getCities().subscribe();
    backend.expectOne(`${TEST_API}/equipment/cities`).flush(['Kigali', 'Musanze']);
  });

  it('passes the rental period to the details endpoint', () => {
    service.getById(15, { startDate: '2027-01-10', endDate: '2027-01-12' }).subscribe();
    const request = backend.expectOne((req) => req.url === `${TEST_API}/equipment/15`);
    expect(request.request.params.get('startDate')).toBe('2027-01-10');
    expect(request.request.params.get('endDate')).toBe('2027-01-12');
    request.flush({});
  });

  it('resolves API image paths against the API origin', () => {
    expect(service.imageSrc('/images/equipment/mock-stage.svg')).toBe('http://localhost:5249/images/equipment/mock-stage.svg');
    expect(service.imageSrc('https://cdn.example/x.png')).toBe('https://cdn.example/x.png');
    expect(service.imageSrc(null)).toBeNull();
  });
});
