import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { toDateOnly } from '../../core/dates';
import { authTokenInterceptor } from '../../core/http/auth-token.interceptor';
import { TEST_API, seedSession } from '../../testing/auth-testing';
import { quote } from '../../testing/booking-testing';
import { detail, wait } from '../../testing/equipment-testing';
import { BookingFlow, QUOTE_DEBOUNCE_MS } from './booking-flow';

describe('Booking flow', () => {
  let harness: RouterTestingHarness;
  let backend: HttpTestingController;
  let router: Router;

  const inDays = (days: number) => toDateOnly(new Date(Date.now() + days * 86_400_000));
  const element = () => harness.routeNativeElement as HTMLElement;
  const button = (label: string) =>
    [...element().querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim() === label)!;

  async function open(url: string): Promise<void> {
    localStorage.clear();
    seedSession('Renter');
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([authTokenInterceptor])),
        provideHttpClientTesting(),
        provideRouter([{ path: 'bookings/new/:id', component: BookingFlow }], withComponentInputBinding()),
      ],
    });
    backend = TestBed.inject(HttpTestingController);
    router = TestBed.inject(Router);
    harness = await RouterTestingHarness.create();
    await harness.navigateByUrl(url);
    backend.expectOne(`${TEST_API}/equipment/15`).flush(detail());
    await harness.fixture.whenStable();
  }

  async function settleQuote(): Promise<ReturnType<HttpTestingController['expectOne']>> {
    await wait(QUOTE_DEBOUNCE_MS + 50);
    await harness.fixture.whenStable();
    return backend.expectOne(`${TEST_API}/bookings/quote`);
  }

  afterEach(() => backend.verify());

  it('pre-fills dates and quantity from the URL and quotes them live', async () => {
    const start = inDays(16);
    const end = inDays(17);
    await open(`/bookings/new/15?start=${start}&end=${end}&qty=2`);

    expect(element().querySelector<HTMLInputElement>('#b-start')!.value).toBe(start);
    expect(element().querySelector<HTMLInputElement>('#b-qty')!.value).toBe('2');

    const request = await settleQuote();
    expect(request.request.body).toEqual({ equipmentId: 15, startDate: start, endDate: end, quantity: 2 });
    expect(request.request.headers.get('Authorization')).toBe('Bearer token-renter');
    request.flush(quote());
    await harness.fixture.whenStable();

    const receipt = element().querySelector('app-receipt')!.textContent!;
    expect(receipt).toContain('2 day(s) × 2 unit(s)');
    expect(receipt).toContain('RF180,000');
    expect(receipt).toContain('RF200,000');
    expect(receipt).toContain('RF380,000');
  });

  it('does not quote invalid ranges', async () => {
    await open(`/bookings/new/15?start=${inDays(5)}&end=${inDays(2)}`);
    await wait(QUOTE_DEBOUNCE_MS + 50);
    await harness.fixture.whenStable();
    backend.expectNone(`${TEST_API}/bookings/quote`);
    expect(element().textContent).toContain('The end date must be on or after the start date.');
    expect(button('Review agreement').disabled).toBe(true);
  });

  it('shows availability conflicts from the quote', async () => {
    await open(`/bookings/new/15?start=${inDays(3)}&end=${inDays(3)}&qty=4`);
    (await settleQuote()).flush(
      { title: 'Conflict', status: 409, detail: 'Only 1 unit(s) are free for those dates.' },
      { status: 409, statusText: 'Conflict' },
    );
    await harness.fixture.whenStable();
    expect(element().textContent).toContain('Only 1 unit(s) are free for those dates.');
  });

  it('requires accepting the agreement, then books and opens the new order', async () => {
    await open(`/bookings/new/15?start=${inDays(16)}&end=${inDays(17)}&qty=2`);
    (await settleQuote()).flush(quote());
    await harness.fixture.whenStable();

    button('Review agreement').click();
    await harness.fixture.whenStable();
    expect(element().querySelector('.agreement')!.textContent).toContain('PROVIDER TERMS AND CONDITIONS');
    expect(button('Confirm booking').disabled).toBe(true);

    element().querySelector<HTMLInputElement>('.accept input')!.click();
    await harness.fixture.whenStable();
    const navigate = vi.spyOn(router, 'navigate').mockResolvedValue(true);
    button('Confirm booking').click();

    const create = backend.expectOne(`${TEST_API}/bookings`);
    expect(create.request.body).toEqual({ snapshotToken: 'snapshot-token-1', acceptTerms: true });
    create.flush({ orderId: 77 }, { status: 201, statusText: 'Created' });
    await harness.fixture.whenStable();

    expect(navigate).toHaveBeenCalledWith(['/bookings', 77], { replaceUrl: true });
  });

  it('offers a fresh quote when the snapshot expired', async () => {
    await open(`/bookings/new/15?start=${inDays(16)}&end=${inDays(17)}`);
    (await settleQuote()).flush(quote());
    await harness.fixture.whenStable();
    button('Review agreement').click();
    await harness.fixture.whenStable();
    element().querySelector<HTMLInputElement>('.accept input')!.click();
    await harness.fixture.whenStable();
    button('Confirm booking').click();

    backend
      .expectOne(`${TEST_API}/bookings`)
      .flush(
        { title: 'Bad Request', status: 400, detail: 'The booking review expired or is invalid. Request a new quote.' },
        { status: 400, statusText: 'Bad Request' },
      );
    await harness.fixture.whenStable();
    expect(element().querySelector('[role=alert]')!.textContent).toContain('The booking review expired');

    button('Get a fresh quote').click();
    await harness.fixture.whenStable();
    expect(element().textContent).toContain('Choose your dates');
    (await settleQuote()).flush(quote({ snapshotToken: 'snapshot-token-2' }));
  });
});
