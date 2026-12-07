import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, TestRequest, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router, Routes, provideRouter, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { adminCategory, adminCompany, adminOrder, adminStats, adminUser } from '../../testing/admin-testing';
import { TEST_API, seedSession } from '../../testing/auth-testing';
import { provideFakeClock } from '../../testing/booking-testing';
import { page, wait } from '../../testing/equipment-testing';
import { AdminShell } from './admin-shell';
import { AdminCategories } from './categories/admin-categories';
import { AdminCompanies } from './companies/admin-companies';
import { AdminOrders } from './orders/admin-orders';
import { AdminOverview } from './overview/admin-overview';
import { SEARCH_DEBOUNCE_MS } from './shared/admin-params';
import { AdminUsers } from './users/admin-users';

const base = `${TEST_API}/admin`;

const ROUTES: Routes = [
  {
    path: 'admin',
    component: AdminShell,
    children: [
      { path: '', component: AdminOverview },
      { path: 'companies', component: AdminCompanies },
      { path: 'categories', component: AdminCategories },
      { path: 'users', component: AdminUsers },
      { path: 'orders', component: AdminOrders },
    ],
  },
];

describe('Admin pages', () => {
  let harness: RouterTestingHarness;
  let backend: HttpTestingController;
  let router: Router;

  const element = () => harness.routeNativeElement as HTMLElement;
  const buttonByText = (text: string, root: ParentNode = element()) =>
    [...root.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim() === text) ?? null;
  const type = (id: string, value: string) => {
    const input = element().querySelector<HTMLInputElement | HTMLTextAreaElement>(`#${id}`)!;
    input.value = value;
    input.dispatchEvent(new Event('input'));
  };
  const stable = () => harness.fixture.whenStable();
  const confirmButton = () => element().querySelector<HTMLButtonElement>('.dialog__confirm')!;
  const list = (path: string) => (): TestRequest => backend.expectOne((req) => req.url === `${base}/${path}`);

  async function open(url: string): Promise<void> {
    localStorage.clear();
    seedSession('Admin');
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter(ROUTES, withComponentInputBinding()), provideFakeClock().provider],
    });
    backend = TestBed.inject(HttpTestingController);
    router = TestBed.inject(Router);
    harness = await RouterTestingHarness.create();
    await harness.navigateByUrl(url);
  }

  afterEach(() => backend.verify());

  describe('overview', () => {
    const companiesRequest = list('companies');

    it('shows platform totals, section links and the pending queue', async () => {
      await open('/admin');
      backend.expectOne(`${base}/stats`).flush(adminStats());
      const queue = companiesRequest();
      expect(queue.request.params.get('status')).toBe('Pending');
      expect(queue.request.params.get('pageSize')).toBe('5');
      queue.flush(page([adminCompany()], { totalCount: 7 }));
      await stable();

      const nav = element().querySelector('nav[aria-label="Admin sections"]')!;
      expect([...nav.querySelectorAll('a')].map((a) => a.textContent?.trim())).toEqual([
        'Overview',
        'Companies',
        'Categories',
        'Users',
        'Orders',
      ]);
      expect(nav.querySelector('[aria-current="page"]')!.textContent).toContain('Overview');

      const tiles = [...element().querySelectorAll('.tile')].map((tile) => [
        tile.querySelector('.tile__label')!.textContent?.trim(),
        tile.querySelector('strong')!.textContent?.trim(),
      ]);
      expect(tiles).toEqual([['Users', '42'], ['Companies', '6'], ['Equipment listed', '118'], ['Orders', '305']]);
      expect(element().querySelector('.tiles')!.textContent).toContain('7 awaiting review');
      expect(element().textContent).toContain('Kigali Sound Co');
      expect(element().textContent).toContain('View all 7');
    });

    it('approves from the queue preview and flips the row to Approved', async () => {
      await open('/admin');
      backend.expectOne(`${base}/stats`).flush(adminStats());
      companiesRequest().flush(page([adminCompany()], { totalCount: 1 }));
      await stable();

      buttonByText('Approve')!.click();
      await stable();
      confirmButton().click();
      const approve = backend.expectOne(`${base}/companies/3/approve`);
      expect(approve.request.body).toBeNull();
      approve.flush(adminCompany({ verificationStatus: 'Approved', verifiedAt: '2026-12-04T09:00:00Z' }));
      await stable();

      expect(element().querySelector('.queue app-status-badge')!.textContent).toContain('Approved');
      expect(buttonByText('Approve')).toBeNull();
      expect(element().textContent).toContain('Kigali Sound Co approved.');
      expect(element().textContent).toContain('0 awaiting review');
    });
  });

  describe('companies', () => {
    const companiesRequest = list('companies');

    it('defaults to the Pending tab and maps tabs to the URL', async () => {
      await open('/admin/companies');
      expect(companiesRequest().request.params.get('status')).toBe('Pending');

      await router.navigateByUrl('/admin/companies?status=all&page=2');
      await stable();
      const all = companiesRequest();
      expect(all.request.params.has('status')).toBe(false);
      expect(all.request.params.get('page')).toBe('2');
      all.flush(page([adminCompany({ verificationStatus: 'Rejected', adminNotes: 'Blurry certificate' })]));
      await stable();
      expect(element().querySelector('[role=tablist] .tabs__tab--active')!.textContent).toContain('All');
      expect(element().textContent).toContain('“Blurry certificate”');
      expect(buttonByText('Approve')).toBeNull();

      buttonByText('Rejected')!.click();
      await stable();
      expect(router.url).toBe('/admin/companies?status=rejected');
      expect(companiesRequest().request.params.get('status')).toBe('Rejected');
    });

    it('requires a reason to reject and updates the status badge in place', async () => {
      await open('/admin/companies');
      companiesRequest().flush(page([adminCompany()]));
      await stable();

      buttonByText('Reject')!.click();
      await stable();
      expect(confirmButton().disabled).toBe(true);
      type('review-note', 'Registration number does not match RDB records');
      await stable();
      expect(confirmButton().disabled).toBe(false);
      confirmButton().click();

      const reject = backend.expectOne(`${base}/companies/3/reject`);
      expect(reject.request.body).toEqual({ notes: 'Registration number does not match RDB records' });
      reject.flush(adminCompany({ verificationStatus: 'Rejected', adminNotes: 'Registration number does not match RDB records' }));
      await stable();

      const row = element().querySelector('tbody tr')!;
      expect(row.querySelector('app-status-badge')!.textContent).toContain('Rejected');
      expect(row.textContent).toContain('Registration number does not match RDB records');
      expect(buttonByText('Reject')).toBeNull();
      expect(element().querySelector('dialog')!.open).toBe(false);
    });

    it('keeps a 409 (already reviewed) in the dialog', async () => {
      await open('/admin/companies');
      companiesRequest().flush(page([adminCompany()]));
      await stable();
      buttonByText('Approve')!.click();
      await stable();
      confirmButton().click();
      backend
        .expectOne(`${base}/companies/3/approve`)
        .flush({ status: 409, detail: "'Kigali Sound Co' is no longer pending review." }, { status: 409, statusText: 'Conflict' });
      await stable();
      const dialog = element().querySelector('dialog')!;
      expect(dialog.open).toBe(true);
      expect(dialog.querySelector('[role=alert]')!.textContent).toContain('no longer pending review');
    });

    it('shows profile details on demand', async () => {
      await open('/admin/companies');
      companiesRequest().flush(page([adminCompany()]));
      await stable();
      expect(element().textContent).not.toContain('KN 5 Rd, Kiyovu');
      buttonByText('Details')!.click();
      await stable();
      expect(element().querySelector('.details')!.textContent).toContain('KN 5 Rd, Kiyovu');
    });
  });

  describe('categories', () => {
    it('creates a category and lists it in name order', async () => {
      await open('/admin/categories');
      backend.expectOne(`${base}/categories`).flush([adminCategory({ categoryId: 1, categoryName: 'Tents' })]);
      await stable();

      type('cat-name', 'Audio');
      element().querySelector<HTMLFormElement>('form')!.dispatchEvent(new Event('submit'));
      const create = backend.expectOne(`${base}/categories`);
      expect(create.request.method).toBe('POST');
      expect(create.request.body).toEqual({ categoryName: 'Audio', description: null });
      create.flush(adminCategory({ categoryId: 2, categoryName: 'Audio', description: null, equipmentCount: 0 }), { status: 201, statusText: 'Created' });
      await stable();

      const names = [...element().querySelectorAll('tbody td[data-label="Name"] .data-table__primary')].map((cell) => cell.textContent?.trim());
      expect(names).toEqual(['Audio', 'Tents']);
      expect(element().textContent).toContain('Audio added.');
      expect(element().querySelector<HTMLInputElement>('#cat-name')!.value).toBe('');
    });

    it('edits a category and shows a duplicate-name 409 on the name field', async () => {
      await open('/admin/categories');
      backend.expectOne(`${base}/categories`).flush([adminCategory()]);
      await stable();

      buttonByText('Edit')!.click();
      await stable();
      expect(element().querySelector('#editor-title')!.textContent).toContain('Edit Audio & Lighting');
      expect(element().querySelector<HTMLInputElement>('#cat-name')!.value).toBe('Audio & Lighting');

      type('cat-name', 'Tents');
      element().querySelector<HTMLFormElement>('form')!.dispatchEvent(new Event('submit'));
      const update = backend.expectOne(`${base}/categories/1`);
      expect(update.request.method).toBe('PUT');
      update.flush({ status: 409, detail: 'A category with this name already exists.' }, { status: 409, statusText: 'Conflict' });
      await stable();
      expect(element().querySelector('.field__error')!.textContent).toContain('A category with this name already exists.');
    });

    it('keeps the 409 in the delete dialog while equipment uses the category', async () => {
      await open('/admin/categories');
      backend.expectOne(`${base}/categories`).flush([adminCategory()]);
      await stable();

      buttonByText('Delete')!.click();
      await stable();
      const dialog = element().querySelector('dialog')!;
      expect(dialog.textContent).toContain('12 equipment items use this category');
      confirmButton().click();
      const remove = backend.expectOne(`${base}/categories/1`);
      expect(remove.request.method).toBe('DELETE');
      remove.flush(
        { status: 409, detail: "This category can't be deleted because equipment is assigned to it." },
        { status: 409, statusText: 'Conflict' },
      );
      await stable();
      expect(dialog.open).toBe(true);
      expect(dialog.querySelector('[role=alert]')!.textContent).toContain('equipment is assigned to it');
      expect(element().querySelectorAll('tbody tr').length).toBe(1);
    });

    it('removes a deleted category from the list', async () => {
      await open('/admin/categories');
      backend.expectOne(`${base}/categories`).flush([adminCategory({ equipmentCount: 0 })]);
      await stable();
      buttonByText('Delete')!.click();
      await stable();
      confirmButton().click();
      backend.expectOne(`${base}/categories/1`).flush(null, { status: 204, statusText: 'No Content' });
      await stable();
      expect(element().textContent).toContain('Audio & Lighting deleted.');
      expect(element().textContent).toContain('No categories yet');
    });
  });

  describe('users', () => {
    const usersRequest = list('users');

    it('reads search, role and page from the URL', async () => {
      await open('/admin/users?q=eric&role=provider&page=2');
      const request = usersRequest();
      expect(request.request.params.get('search')).toBe('eric');
      expect(request.request.params.get('role')).toBe('Provider');
      expect(request.request.params.get('page')).toBe('2');
      request.flush(page([adminUser({ fullName: 'Eric Mugisha', role: 'Provider' })]));
      await stable();
      expect(element().querySelector<HTMLInputElement>('#user-search')!.value).toBe('eric');
      expect(element().querySelector('[role=tablist] .tabs__tab--active')!.textContent).toContain('Provider');
      expect(element().querySelector('td[data-label="Role"]')!.textContent).toContain('Provider');
    });

    it('debounces the search box into the URL and resets to page 1', async () => {
      await open('/admin/users?page=3');
      usersRequest().flush(page([adminUser()]));
      await stable();

      type('user-search', 'al');
      type('user-search', 'aline');
      await wait(SEARCH_DEBOUNCE_MS + 50);
      await stable();
      expect(router.url).toBe('/admin/users?q=aline');
      const request = usersRequest();
      expect(request.request.params.get('search')).toBe('aline');
      expect(request.request.params.get('page')).toBe('1');
      request.flush(page([]));
      await stable();
      expect(element().textContent).toContain('No name or email contains “aline”.');
    });

    it('filters by role from the tabs', async () => {
      await open('/admin/users');
      usersRequest().flush(page([adminUser()]));
      await stable();
      buttonByText('Admin')!.click();
      await stable();
      expect(router.url).toBe('/admin/users?role=admin');
      expect(usersRequest().request.params.get('role')).toBe('Admin');
    });

    it('shows two-step status and offers a reset only when it is on', async () => {
      await open('/admin/users');
      usersRequest().flush(
        page([
          adminUser({ userId: 1, fullName: 'Aline Uwase', twoFactorEnabled: false }),
          adminUser({ userId: 2, fullName: 'Eric Mugisha', role: 'Provider', twoFactorEnabled: true }),
        ]),
      );
      await stable();

      const states = [...element().querySelectorAll('td[data-label="Two-step"]')].map((cell) => cell.textContent?.trim());
      expect(states).toEqual(['Off', 'On']);
      expect(element().querySelectorAll('.mfa-reset').length).toBe(1);
    });

    it('resets two-step after confirmation and reloads the list', async () => {
      await open('/admin/users');
      usersRequest().flush(page([adminUser({ userId: 2, fullName: 'Eric Mugisha', role: 'Provider', twoFactorEnabled: true })]));
      await stable();

      element().querySelector<HTMLButtonElement>('.mfa-reset')!.click();
      await stable();
      expect(element().querySelector('dialog')!.textContent).toContain('Eric Mugisha will be signed out everywhere');
      expect(element().querySelector('dialog')!.textContent).toContain('set up an authenticator app again');

      confirmButton().click();
      const reset = backend.expectOne(`${base}/users/2/mfa/reset`);
      expect(reset.request.method).toBe('POST');
      reset.flush(null, { status: 204, statusText: 'No Content' });
      await stable();

      usersRequest().flush(page([adminUser({ userId: 2, fullName: 'Eric Mugisha', role: 'Provider', twoFactorEnabled: false })]));
      await stable();
      expect(element().querySelector('td[data-label="Two-step"]')!.textContent?.trim()).toBe('Off');
    });
  });

  describe('orders', () => {
    const ordersRequest = list('orders');

    it('lists every order with provider, renter, total and status', async () => {
      await open('/admin/orders');
      const request = ordersRequest();
      expect(request.request.params.has('status')).toBe(false);
      request.flush(page([adminOrder()]));
      await stable();

      const row = element().querySelector('tbody tr')!;
      expect(row.querySelector('.ref')!.textContent).toContain('GG-261203-K7P2QD');
      expect(row.querySelector('td[data-label="Provider"]')!.textContent).toContain('Kigali Sound Co');
      expect(row.querySelector('td[data-label="Renter"]')!.textContent).toContain('Aline Uwase');
      expect(row.querySelector('td[data-label="Total"]')!.textContent).toContain('180,000');
      expect(row.querySelector('app-status-badge')!.textContent).toContain('Active');
    });

    it('filters by status through the URL', async () => {
      await open('/admin/orders?status=expired');
      expect(ordersRequest().request.params.get('status')).toBe('Expired');
      await stable();
      expect(element().querySelector<HTMLSelectElement>('#order-status')!.value).toBe('Expired');

      const select = element().querySelector<HTMLSelectElement>('#order-status')!;
      select.value = 'Cancelled';
      select.dispatchEvent(new Event('change'));
      await stable();
      expect(router.url).toBe('/admin/orders?status=cancelled');
      expect(ordersRequest().request.params.get('status')).toBe('Cancelled');
    });
  });
});
