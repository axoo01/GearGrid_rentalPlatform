import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, TestRequest, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { TEST_API, seedSession } from '../../testing/auth-testing';
import { FakeClock, order, provideFakeClock, summary } from '../../testing/booking-testing';
import { page } from '../../testing/equipment-testing';
import { Rentals } from './rentals';

describe('My rentals dashboard', () => {
  let harness: RouterTestingHarness;
  let backend: HttpTestingController;
  let router: Router;
  let clock: FakeClock;

  const element = () => harness.routeNativeElement as HTMLElement;
  const listRequest = (): TestRequest => backend.expectOne((req) => req.url === `${TEST_API}/bookings/my`);
  const summaryRequest = (): TestRequest => backend.expectOne(`${TEST_API}/bookings/my/summary`);

  async function open(url = '/rentals'): Promise<void> {
    localStorage.clear();
    seedSession('Renter');
    const fake = provideFakeClock();
    clock = fake.clock;
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([{ path: 'rentals', component: Rentals }]),
        fake.provider,
      ],
    });
    backend = TestBed.inject(HttpTestingController);
    router = TestBed.inject(Router);
    harness = await RouterTestingHarness.create();
    await harness.navigateByUrl(url);
  }

  async function load(items = [order(), order({ orderId: 42, orderReference: 'GG-261125-M3XR8T', status: 'Approved', expiresAt: null })]): Promise<void> {
    summaryRequest().flush(summary({ nextUp: items[1] ?? null }));
    listRequest().flush(page(items, { pageSize: 10 }));
    await harness.fixture.whenStable();
  }

  afterEach(() => backend.verify());

  it('shows summary tiles and the next rental', async () => {
    await open();
    await load();
    const stats = [...element().querySelectorAll('.stat')].map(
      (tile) => `${tile.querySelector('p')!.textContent!.trim()} ${tile.querySelector('strong')!.textContent!.trim()}`,
    );
    expect(stats).toEqual(['Awaiting provider 1', 'Upcoming & active 1', 'All bookings 4', 'Confirmed spend RF680,000']);
    expect(element().querySelector('.next')!.textContent).toContain('GG-261125-M3XR8T');
  });

  it('switches tabs through the URL and requests that status', async () => {
    await open();
    await load();
    [...element().querySelectorAll<HTMLButtonElement>('.tabs__tab')].find((tab) => tab.textContent === 'Past')!.click();
    await harness.fixture.whenStable();

    expect(router.url).toBe('/rentals?tab=past');
    const request = listRequest();
    expect(request.request.params.get('status')).toBe('past');
    request.flush(page([]));
    await harness.fixture.whenStable();
    expect(element().textContent).toContain('No past bookings');
  });

  it('shows a live hold countdown that flips to Expired at zero', async () => {
    await open();
    await load([order()]); // expires 10:25:00, clock starts at 10:00:00
    const statusCell = () => element().querySelector('td[data-label="Status"]')!.textContent!;
    expect(statusCell()).toContain('Pending');
    expect(statusCell()).toContain('Hold expires in 25:00');

    clock.advance(24 * 60 * 1000 + 30 * 1000);
    await harness.fixture.whenStable();
    expect(statusCell()).toContain('Hold expires in 0:30');

    clock.advance(30 * 1000);
    await harness.fixture.whenStable();
    expect(statusCell()).toContain('Expired');
    expect(statusCell()).not.toContain('Hold expires');
    expect(element().querySelector('.row-menu__toggle')).toBeNull();
  });

  it('cancels a pending booking from the row menu after confirmation', async () => {
    await open();
    await load();
    const toggles = element().querySelectorAll<HTMLButtonElement>('.row-menu__toggle');
    expect(toggles.length).toBe(1); // only the Pending row
    toggles[0].click();
    await harness.fixture.whenStable();
    element().querySelector<HTMLButtonElement>('.row-menu__item')!.click();
    await harness.fixture.whenStable();

    const dialog = element().querySelector('dialog')!;
    expect(dialog.open).toBe(true);
    expect(dialog.textContent).toContain('GG-261203-K7P2QD');
    dialog.querySelector<HTMLButtonElement>('.dialog__confirm')!.click();

    backend.expectOne(`${TEST_API}/bookings/41/cancel`).flush(null, { status: 204, statusText: 'No Content' });
    await harness.fixture.whenStable();
    expect(element().textContent).toContain('Booking GG-261203-K7P2QD was cancelled.');
    await load([order({ status: 'Cancelled' })]);
    expect(element().querySelector('dialog')!.open).toBe(false);
  });

  it('keeps the dialog open with the reason when cancelling fails', async () => {
    await open();
    await load();
    element().querySelector<HTMLButtonElement>('.row-menu__toggle')!.click();
    await harness.fixture.whenStable();
    element().querySelector<HTMLButtonElement>('.row-menu__item')!.click();
    await harness.fixture.whenStable();
    element().querySelector<HTMLButtonElement>('.dialog__confirm')!.click();

    backend
      .expectOne(`${TEST_API}/bookings/41/cancel`)
      .flush(
        { title: 'Conflict', status: 409, detail: 'That booking is no longer pending and cannot be cancelled.' },
        { status: 409, statusText: 'Conflict' },
      );
    await harness.fixture.whenStable();
    expect(element().querySelector('dialog [role=alert]')!.textContent).toContain('no longer pending');
    await load([order({ status: 'Approved' })]);
  });
});
