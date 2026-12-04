import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, TestRequest, provideHttpClientTesting } from '@angular/common/http/testing';
import { Type } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, Routes, provideRouter, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { TEST_API, seedSession } from '../../testing/auth-testing';
import { FakeClock, provideFakeClock } from '../../testing/booking-testing';
import { page } from '../../testing/equipment-testing';
import { company, formDataEntries, providerItem, providerOrder } from '../../testing/provider-testing';
import { EquipmentForm } from './equipment-form/equipment-form';
import { ProviderEquipmentList } from './equipment/provider-equipment';
import { ProviderOrders } from './orders/provider-orders';
import { ProviderOverview } from './overview/provider-overview';

const base = `${TEST_API}/provider`;

describe('Provider pages', () => {
  let harness: RouterTestingHarness;
  let backend: HttpTestingController;
  let router: Router;
  let clock: FakeClock;

  const element = () => harness.routeNativeElement as HTMLElement;
  const buttonByText = (text: string, root: ParentNode = element()) =>
    [...root.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim() === text) ?? null;
  const type = (id: string, value: string) => {
    const input = element().querySelector<HTMLInputElement | HTMLTextAreaElement>(`#${id}`)!;
    input.value = value;
    input.dispatchEvent(new Event('input'));
  };
  const stable = () => harness.fixture.whenStable();

  async function open(url: string, routes: Routes): Promise<void> {
    localStorage.clear();
    seedSession('Provider');
    const fake = provideFakeClock();
    clock = fake.clock;
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter(routes, withComponentInputBinding()), fake.provider],
    });
    backend = TestBed.inject(HttpTestingController);
    router = TestBed.inject(Router);
    harness = await RouterTestingHarness.create();
    await harness.navigateByUrl(url);
  }

  const route = (path: string, component: Type<unknown>) => ({ path, component });

  afterEach(() => backend.verify());

  describe('overview', () => {
    it('creates a company profile when none exists', async () => {
      await open('/provider', [route('provider', ProviderOverview)]);
      backend.expectOne(`${base}/company`).flush({ status: 404 }, { status: 404, statusText: 'Not Found' });
      await stable();
      expect(element().textContent).toContain('Create your company profile');

      type('c-name', 'Kigali Sound Co');
      type('c-reg', 'RW-1');
      type('c-desc', 'PA systems');
      type('c-phone', '0788654321');
      type('c-email', 'bookings@kigalisound.test');
      type('c-city', 'Kigali');
      type('c-address', 'KN 5 Rd');
      type('c-terms', '1. Return clean.');
      element().querySelector<HTMLFormElement>('form')!.dispatchEvent(new Event('submit'));

      const save = backend.expectOne(`${base}/company`);
      expect(save.request.method).toBe('POST');
      expect(save.request.body).toMatchObject({ companyName: 'Kigali Sound Co', city: 'Kigali' });
      save.flush(company({ verificationStatus: 'Pending', verifiedAt: null }), { status: 201, statusText: 'Created' });
      await stable();

      expect(element().textContent).toContain('An admin will review it');
      expect(element().querySelector('app-status-badge')!.textContent).toContain('Pending');
    });

    it('shows the admin reason for a rejected company and resubmits', async () => {
      await open('/provider', [route('provider', ProviderOverview)]);
      backend.expectOne(`${base}/company`).flush(company({ verificationStatus: 'Rejected', adminNotes: 'Registration number does not match RDB records.', verifiedAt: null }));
      await stable();

      expect(element().querySelector('.admin-note')!.textContent).toContain('Registration number does not match RDB records.');
      expect(element().querySelector<HTMLInputElement>('#c-reg')!.value).toBe('RW-2024-118');

      type('c-reg', 'RW-2024-119');
      buttonByText('Save and resubmit')!.click();
      const save = backend.expectOne(`${base}/company`);
      expect(save.request.body.registrationNumber).toBe('RW-2024-119');
      save.flush(company({ verificationStatus: 'Pending', registrationNumber: 'RW-2024-119', verifiedAt: null }));
      await stable();
      expect(element().textContent).toContain('resubmitted for review');
    });

    it('shows quick links with live counts once approved', async () => {
      await open('/provider', [route('provider', ProviderOverview)]);
      backend.expectOne(`${base}/company`).flush(company());
      await stable();
      backend.expectOne(`${base}/equipment`).flush([providerItem(), providerItem({ equipmentId: 16, status: 'Maintenance' })]);
      backend.expectOne((req) => req.url === `${base}/orders`).flush(page([], { totalCount: 3 }));
      await stable();

      const links = [...element().querySelectorAll('.quick-link')].map((link) => link.textContent!.replace(/\s+/g, ' '));
      expect(links[0]).toContain('2');
      expect(links[0]).toContain('1 available today');
      expect(links[1]).toContain('3');
    });
  });

  describe('equipment list', () => {
    const routes = [route('provider/equipment', ProviderEquipmentList), route('equipment/:id', ProviderEquipmentList)];

    it('lists asset codes, status and units, and deletes after confirmation', async () => {
      await open('/provider/equipment', routes);
      backend.expectOne(`${base}/equipment`).flush([providerItem(), providerItem({ equipmentId: 16, name: 'Generator', serialOrAssetCode: 'KSC-PWR-005', status: 'Rented', availableQuantity: 0 })]);
      await stable();

      const text = element().querySelector('table')!.textContent!;
      expect(text).toContain('KSC-AUD-015');
      expect(text).toContain('3 / 4');
      expect(text).toContain('Rented');
      expect(text).toContain('RF100,000');

      element().querySelectorAll<HTMLButtonElement>('.row-menu__toggle')[1].click();
      await stable();
      buttonByText('Delete')!.click();
      await stable();
      const dialog = element().querySelector('dialog')!;
      expect(dialog.open).toBe(true);
      expect(dialog.textContent).toContain('KSC-PWR-005');

      dialog.querySelector<HTMLButtonElement>('.dialog__confirm')!.click();
      backend.expectOne(`${base}/equipment/16`).flush(
        { status: 409, detail: 'This item has rental orders and cannot be deleted. Set it to Maintenance instead.' },
        { status: 409, statusText: 'Conflict' },
      );
      await stable();
      expect(dialog.querySelector('[role=alert]')!.textContent).toContain('Set it to Maintenance instead.');
    });

    it('explains that equipment is locked until the company is approved', async () => {
      await open('/provider/equipment', routes);
      backend.expectOne(`${base}/equipment`).flush({ status: 409, detail: 'Equipment management is available after your company is approved.' }, { status: 409, statusText: 'Conflict' });
      await stable();
      expect(element().textContent).toContain('Waiting for approval');
    });
  });

  describe('equipment form', () => {
    const routes = [
      route('provider/equipment/new', EquipmentForm),
      route('provider/equipment/:id/edit', EquipmentForm),
      route('provider/equipment', EquipmentForm),
    ];

    function categories(): void {
      backend.expectOne(`${TEST_API}/equipment/categories`).flush([
        { categoryId: 1, categoryName: 'Audio & Lighting' },
        { categoryId: 3, categoryName: 'Power & Generators' },
      ]);
    }

    function chooseFile(file: File): void {
      const input = element().querySelector<HTMLInputElement>('#e-image')!;
      Object.defineProperty(input, 'files', { value: [file], configurable: true });
      input.dispatchEvent(new Event('change'));
    }

    it('adds equipment with a photo via multipart and returns to the list', async () => {
      URL.createObjectURL ??= () => 'blob:preview';
      URL.revokeObjectURL ??= () => undefined;
      await open('/provider/equipment/new', routes);
      categories();
      backend.expectOne(`${base}/equipment`).flush([]);
      await stable();

      const select = element().querySelector<HTMLSelectElement>('#e-category')!;
      select.value = select.options[2].value;
      select.dispatchEvent(new Event('change'));
      type('e-name', 'Silent generator');
      type('e-code', 'KSC-PWR-006');
      type('e-desc', '5 kVA diesel');
      type('e-rate', '60000');
      type('e-deposit', '150000');
      type('e-qty', '2');
      chooseFile(new File(['x'], 'generator.webp', { type: 'image/webp' }));
      await stable();
      expect(element().querySelector('.upload__preview img')).not.toBeNull();

      const navigate = vi.spyOn(router, 'navigate').mockResolvedValue(true);
      element().querySelector<HTMLFormElement>('form')!.dispatchEvent(new Event('submit'));
      const create = backend.expectOne(`${base}/equipment`);
      expect(create.request.method).toBe('POST');
      expect(formDataEntries(create.request.body)).toMatchObject({
        categoryId: '3',
        name: 'Silent generator',
        totalQuantity: '2',
        image: 'generator.webp',
      });
      expect(formDataEntries(create.request.body)['status']).toBeUndefined();
      create.flush(providerItem({ name: 'Silent generator' }), { status: 201, statusText: 'Created' });
      await stable();
      expect(navigate).toHaveBeenCalledWith(['/provider/equipment'], { state: { notice: 'Silent generator was added.' } });
    });

    it('rejects unsupported image files before uploading', async () => {
      await open('/provider/equipment/new', routes);
      categories();
      backend.expectOne(`${base}/equipment`).flush([]);
      await stable();
      chooseFile(new File(['x'], 'manual.pdf', { type: 'application/pdf' }));
      await stable();
      expect(element().textContent).toContain('Only .jpg, .jpeg, .png or .webp images are allowed.');
    });

    it('keeps a Rented item rentable and shows server field errors', async () => {
      await open('/provider/equipment/16/edit', routes);
      categories();
      backend.expectOne(`${base}/equipment/16`).flush(providerItem({ equipmentId: 16, status: 'Rented', availableQuantity: 0 }));
      await stable();

      const status = element().querySelector<HTMLSelectElement>('#e-status')!;
      expect([...status.options].map((o) => o.textContent?.trim())[0]).toContain('Rented today');
      type('e-qty', '1');
      element().querySelector<HTMLFormElement>('form')!.dispatchEvent(new Event('submit'));

      const update = backend.expectOne(`${base}/equipment/16`);
      expect(update.request.method).toBe('PUT');
      expect(formDataEntries(update.request.body)['status']).toBe('Rented');
      update.flush(
        { status: 400, title: 'One or more validation errors occurred.', errors: { totalQuantity: ['Up to 2 unit(s) are booked on a single day, so the total cannot be lower than that.'] } },
        { status: 400, statusText: 'Bad Request' },
      );
      await stable();
      expect(element().textContent).toContain('Up to 2 unit(s) are booked on a single day');
    });
  });

  describe('orders queue', () => {
    const routes = [route('provider/orders', ProviderOrders)];
    const ordersRequest = (): TestRequest => backend.expectOne((req) => req.url === `${base}/orders`);

    it('loads the pending queue by default', async () => {
      await open('/provider/orders', routes);
      expect(ordersRequest().request.params.get('status')).toBe('pending');
    });

    it('requires a reason before rejecting', async () => {
      await open('/provider/orders', routes);
      ordersRequest().flush(page([providerOrder()]));
      await stable();
      expect(element().querySelector('td[data-label="Status"]')!.textContent).toContain('Hold expires in 25:00');

      buttonByText('Reject')!.click();
      await stable();
      const confirm = element().querySelector<HTMLButtonElement>('.dialog__confirm')!;
      expect(confirm.disabled).toBe(true);
      type('action-note', 'Already booked for a private event');
      await stable();
      expect(confirm.disabled).toBe(false);

      confirm.click();
      expect(backend.expectOne(`${base}/orders/41/reject`).request.body).toEqual({ notes: 'Already booked for a private event' });
    });

    it('approves with an empty body and reloads the queue', async () => {
      await open('/provider/orders', routes);
      ordersRequest().flush(page([providerOrder()]));
      await stable();
      buttonByText('Approve')!.click();
      await stable();
      element().querySelector<HTMLButtonElement>('.dialog__confirm')!.click();

      const approve = backend.expectOne(`${base}/orders/41/approve`);
      expect(approve.request.body).toBeNull();
      approve.flush(providerOrder({ status: 'Approved' }));
      await stable();
      expect(element().textContent).toContain('GG-261203-K7P2QD approved.');
      ordersRequest().flush(page([]));
    });

    it('offers handover for approved and return for active orders in History', async () => {
      await open('/provider/orders?status=history', routes);
      const request = ordersRequest();
      expect(request.request.params.get('status')).toBe('history');
      request.flush(page([
        providerOrder({ orderId: 1, status: 'Approved', expiresAt: null }),
        providerOrder({ orderId: 2, status: 'Active', expiresAt: null }),
        providerOrder({ orderId: 3, status: 'Completed', expiresAt: null }),
      ]));
      await stable();

      const rows = element().querySelectorAll('tbody tr');
      expect(rows[0].textContent).toContain('Mark handed over');
      expect(rows[1].textContent).toContain('Mark returned');
      expect(rows[2].querySelectorAll('.order-actions button').length).toBe(0);
    });

    it('hides approve/reject once a hold expires', async () => {
      await open('/provider/orders', routes);
      ordersRequest().flush(page([providerOrder()]));
      await stable();
      expect(buttonByText('Approve')).not.toBeNull();
      clock.advance(25 * 60 * 1000);
      await stable();
      expect(buttonByText('Approve')).toBeNull();
      expect(element().querySelector('td[data-label="Status"]')!.textContent).toContain('Expired');
    });

    it('switches tabs through the URL', async () => {
      await open('/provider/orders', routes);
      ordersRequest().flush(page([]));
      await stable();
      buttonByText('History')!.click();
      await stable();
      expect(router.url).toBe('/provider/orders?status=history');
      ordersRequest().flush(page([]));
    });
  });
});
