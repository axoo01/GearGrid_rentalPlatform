import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { UserRole } from '../../core/auth/auth.models';
import { toDateOnly } from '../../core/dates';
import { authTokenInterceptor } from '../../core/http/auth-token.interceptor';
import { TEST_API, seedSession } from '../../testing/auth-testing';
import { detail, page, wait } from '../../testing/equipment-testing';
import { validateRange } from '../../core/booking/rental-rules';
import { AVAILABILITY_DEBOUNCE_MS, EquipmentDetailPage } from './equipment-detail';

describe('Equipment details page', () => {
  let harness: RouterTestingHarness;
  let backend: HttpTestingController;
  let router: Router;

  const inDays = (days: number) => toDateOnly(new Date(Date.now() + days * 86_400_000));
  const element = () => harness.routeNativeElement as HTMLElement;

  async function open(role?: UserRole): Promise<void> {
    localStorage.clear();
    if (role) {
      seedSession(role);
    }
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([authTokenInterceptor])),
        provideHttpClientTesting(),
        provideRouter([{ path: 'equipment/:id', component: EquipmentDetailPage }], withComponentInputBinding()),
      ],
    });
    backend = TestBed.inject(HttpTestingController);
    router = TestBed.inject(Router);
    harness = await RouterTestingHarness.create();
    await harness.navigateByUrl('/equipment/15');
    backend.expectOne(`${TEST_API}/equipment/15`).flush(detail());
    await harness.fixture.whenStable();
    backend.expectOne((req) => req.url === `${TEST_API}/equipment` && req.params.get('keyword') === 'Kigali Sound Co').flush(page([]));
    await harness.fixture.whenStable();
  }

  async function chooseDates(start: string, end: string, quantity?: number): Promise<void> {
    const set = (id: string, value: string) => {
      const input = element().querySelector<HTMLInputElement>(`#${id}`)!;
      input.value = value;
      input.dispatchEvent(new Event('input'));
    };
    set('d-start', start);
    set('d-end', end);
    if (quantity) {
      set('d-qty', String(quantity));
    }
    await wait(AVAILABILITY_DEBOUNCE_MS + 50);
    await harness.fixture.whenStable();
  }

  const primaryButton = () => element().querySelector<HTMLButtonElement>('.checker .btn--block')!;

  afterEach(() => backend.verify());

  it('shows specs, rate, deposit and provider info without asset codes', async () => {
    await open();
    const text = element().textContent!;
    expect(text).toContain('JBL PRX815 powered speaker');
    expect(text).toContain('RF45,000');
    expect(text).toContain('RF100,000');
    expect(text).toContain('Keep covered outdoors.');
    expect(text).toContain('Provided by');
    expect(text).toContain('4 of 4 units free today');
  });

  it('checks availability for the chosen dates before login and shows an estimate', async () => {
    await open();
    await chooseDates(inDays(10), inDays(11), 2);

    const request = backend.expectOne((req) => req.url === `${TEST_API}/equipment/15` && req.params.has('startDate'));
    expect(request.request.params.get('startDate')).toBe(inDays(10));
    expect(request.request.params.get('endDate')).toBe(inDays(11));
    expect(request.request.headers.has('Authorization')).toBe(false);
    request.flush(detail({ availableQuantity: 3 }));
    await harness.fixture.whenStable();

    const text = element().textContent!;
    expect(text).toContain('3 of 4 units free for 2 days');
    expect(text).toContain('RF180,000'); // 45,000 × 2 days × 2 units
    expect(text).toContain('RF380,000'); // + 2 × 100,000 deposit
  });

  it('flags invalid ranges without calling the API', async () => {
    await open();
    await chooseDates(inDays(5), inDays(2));
    expect(element().textContent).toContain('The end date must be on or after the start date.');
    expect(primaryButton().disabled).toBe(true);
  });

  it('sends signed-out visitors to log in with a returnUrl carrying dates and quantity', async () => {
    await open();
    await chooseDates(inDays(10), inDays(11), 2);
    backend.expectOne((req) => req.params.has('startDate')).flush(detail({ availableQuantity: 3 }));
    await harness.fixture.whenStable();
    const navigate = vi.spyOn(router, 'navigate').mockResolvedValue(true);

    expect(primaryButton().textContent).toContain('Log in to book');
    primaryButton().click();

    expect(navigate).toHaveBeenCalledWith(['/login'], {
      queryParams: { returnUrl: `/bookings/new/15?start=${inDays(10)}&end=${inDays(11)}&qty=2` },
    });
  });

  it('takes renters straight to the booking flow', async () => {
    await open('Renter');
    const navigate = vi.spyOn(router, 'navigateByUrl').mockResolvedValue(true);
    expect(primaryButton().textContent).toContain('Continue to booking');
    primaryButton().click();
    expect(navigate).toHaveBeenCalledWith('/bookings/new/15');
  });

  it('blocks booking when the requested quantity exceeds availability', async () => {
    await open('Renter');
    await chooseDates(inDays(3), inDays(3), 3);
    backend.expectOne((req) => req.params.has('startDate')).flush(detail({ availableQuantity: 1 }));
    await harness.fixture.whenStable();

    expect(element().textContent).toContain('Only 1 unit(s) are free for those dates.');
    expect(primaryButton().disabled).toBe(true);
  });

  it('explains that providers and admins cannot book', async () => {
    await open('Provider');
    expect(primaryButton().disabled).toBe(true);
    expect(primaryButton().textContent).toContain('Booking is for renter accounts');
  });
});

describe('validateRange', () => {
  it('mirrors the API rules', () => {
    expect(validateRange('2027-01-01', '2027-01-01', '2026-12-03')).toBeNull();
    expect(validateRange('2026-12-01', '2026-12-05', '2026-12-03')).toContain('past');
    expect(validateRange('2027-01-01', '2027-04-15', '2026-12-03')).toContain('at most 90 days');
    expect(validateRange('', '2027-01-01', '2026-12-03')).toContain('both');
  });
});
