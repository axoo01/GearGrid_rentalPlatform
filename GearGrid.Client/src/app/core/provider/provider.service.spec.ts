import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { TEST_API } from '../../testing/auth-testing';
import { formDataEntries } from '../../testing/provider-testing';
import { ProviderService } from './provider.service';

describe('ProviderService', () => {
  let service: ProviderService;
  let backend: HttpTestingController;
  const base = `${TEST_API}/provider`;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    service = TestBed.inject(ProviderService);
    backend = TestBed.inject(HttpTestingController);
  });

  afterEach(() => backend.verify());

  it('reads and saves the company profile with POST', () => {
    service.getCompany().subscribe();
    backend.expectOne(`${base}/company`).flush({});
    service.saveCompany({ companyName: 'X' } as never).subscribe();
    const save = backend.expectOne(`${base}/company`);
    expect(save.request.method).toBe('POST');
    save.flush({});
  });

  it('sends equipment as multipart/form-data with the image in the same request', () => {
    const image = new File(['img'], 'speaker.png', { type: 'image/png' });
    service
      .createEquipment({
        categoryId: 1,
        name: ' Speaker ',
        serialOrAssetCode: 'KSC-1',
        description: 'Loud',
        dailyRate: 45000,
        securityDeposit: 0,
        totalQuantity: 2,
        specificTerms: '',
        image,
      })
      .subscribe();
    const create = backend.expectOne(`${base}/equipment`);
    expect(create.request.method).toBe('POST');
    expect(create.request.body instanceof FormData).toBe(true);
    expect(formDataEntries(create.request.body)).toEqual({
      categoryId: '1',
      name: 'Speaker',
      serialOrAssetCode: 'KSC-1',
      description: 'Loud',
      dailyRate: '45000',
      securityDeposit: '0',
      totalQuantity: '2',
      image: 'speaker.png',
    });
    create.flush({});

    service
      .updateEquipment(15, { categoryId: 1, name: 'S', serialOrAssetCode: 'K', description: 'D', dailyRate: 1, securityDeposit: 0, totalQuantity: 1, status: 'Rented' })
      .subscribe();
    const update = backend.expectOne(`${base}/equipment/15`);
    expect(update.request.method).toBe('PUT');
    expect(formDataEntries(update.request.body)['status']).toBe('Rented');
    expect(formDataEntries(update.request.body)['image']).toBeUndefined();
    update.flush({});
  });

  it('pages orders by tab', () => {
    service.getOrders('history', 2, 10).subscribe();
    const request = backend.expectOne((req) => req.url === `${base}/orders`);
    expect(request.request.params.get('status')).toBe('history');
    expect(request.request.params.get('page')).toBe('2');
    request.flush({});
  });

  it('approves with no body unless there is a note, and always sends the rejection reason', () => {
    service.approveOrder(41).subscribe();
    expect(backend.expectOne(`${base}/orders/41/approve`).request.body).toBeNull();
    service.approveOrder(41, '  Pick up after 8:00 ').subscribe();
    expect(backend.expectOne(`${base}/orders/41/approve`).request.body).toEqual({ notes: 'Pick up after 8:00' });
    service.rejectOrder(41, ' Booked privately ').subscribe();
    expect(backend.expectOne(`${base}/orders/41/reject`).request.body).toEqual({ notes: 'Booked privately' });
    service.activateOrder(41).subscribe();
    backend.expectOne(`${base}/orders/41/activate`);
    service.completeOrder(41).subscribe();
    backend.expectOne(`${base}/orders/41/complete`);
    service.deleteEquipment(15).subscribe();
    expect(backend.expectOne(`${base}/equipment/15`).request.method).toBe('DELETE');
  });
});
