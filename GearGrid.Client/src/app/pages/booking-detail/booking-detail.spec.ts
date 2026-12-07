import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { BookingOrder } from '../../core/booking/booking.models';
import { TEST_API, seedSession } from '../../testing/auth-testing';
import { FakeClock, order, provideFakeClock } from '../../testing/booking-testing';
import { BookingDetail } from './booking-detail';

describe('Booking details page', () => {
  let harness: RouterTestingHarness;
  let backend: HttpTestingController;
  let clock: FakeClock;

  const element = () => harness.routeNativeElement as HTMLElement;
  /** The page's Cancel button (the closed confirm dialog also contains the words, so match the button). */
  const cancelButton = () => element().querySelector<HTMLButtonElement>('.btn--danger-outline');

  async function open(data: BookingOrder | null, status = 200): Promise<void> {
    localStorage.clear();
    seedSession('Renter');
    const fake = provideFakeClock();
    clock = fake.clock;
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([{ path: 'bookings/:id', component: BookingDetail }], withComponentInputBinding()),
        fake.provider,
      ],
    });
    backend = TestBed.inject(HttpTestingController);
    harness = await RouterTestingHarness.create();
    await harness.navigateByUrl('/bookings/41');
    backend.expectOne(`${TEST_API}/bookings/41`).flush(data, { status, statusText: status === 200 ? 'OK' : 'Not Found' });
    await harness.fixture.whenStable();
  }

  afterEach(() => backend.verify());

  it('shows a pending booking with countdown, receipt and hidden contact details', async () => {
    await open(order());
    const text = element().textContent!;
    expect(text).toContain('GG-261203-K7P2QD');
    expect(text).toContain('Hold expires in 25:00');
    expect(element().querySelector('app-receipt')!.textContent).toContain('RF180,000');
    expect(text).toContain('appear here once the provider approves');
    expect(text).not.toContain('0788654321');
    expect(element().querySelector('.agreement')!.textContent).toContain('Refundable security deposit');
  });

  it('flips to Expired and removes Cancel when the hold runs out', async () => {
    await open(order());
    expect(cancelButton()).not.toBeNull();
    clock.advance(25 * 60 * 1000);
    await harness.fixture.whenStable();
    expect(element().querySelector('app-status-badge')!.textContent).toContain('Expired');
    expect(cancelButton()).toBeNull();
  });

  it('shows provider contact details once approved', async () => {
    await open(order({ status: 'Approved', expiresAt: null, providerNotes: 'Pick up after 8:00. Bring ID.' }));
    const text = element().textContent!;
    expect(text).toContain('KN 5 Rd, Kiyovu, Kigali');
    expect(element().querySelector('a[href="tel:0788654321"]')).not.toBeNull();
    expect(element().querySelector('a[href="mailto:bookings@kigalisound.test"]')).not.toBeNull();
    expect(text).toContain('Note from provider:');
    expect(cancelButton()).toBeNull();
  });

  it('shows the rejection reason', async () => {
    await open(order({ status: 'Rejected', expiresAt: null, providerNotes: 'Already booked for a private event.' }));
    const note = element().querySelector('.provider-note--rejected')!;
    expect(note.textContent).toContain('Reason from provider:');
    expect(note.textContent).toContain('Already booked for a private event.');
  });

  it('cancels after confirmation and reloads the order', async () => {
    await open(order());
    [...element().querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim() === 'Cancel request')!.click();
    await harness.fixture.whenStable();
    expect(element().querySelector('dialog')!.open).toBe(true);

    element().querySelector<HTMLButtonElement>('.dialog__confirm')!.click();
    backend.expectOne(`${TEST_API}/bookings/41/cancel`).flush(null, { status: 204, statusText: 'No Content' });
    await harness.fixture.whenStable();
    backend.expectOne(`${TEST_API}/bookings/41`).flush(order({ status: 'Cancelled' }));
    await harness.fixture.whenStable();

    expect(element().textContent).toContain('Your booking request was cancelled.');
    expect(element().querySelector('app-status-badge')!.textContent).toContain('Cancelled');
  });

  it('prints a one-page receipt with the order breakdown, then clears the print mode', async () => {
    await open(order({ status: 'Approved', expiresAt: null }));
    const receipt = element().querySelector('app-print-receipt')!;
    expect(receipt.textContent).toContain('GG-261203-K7P2QD');
    expect(receipt.textContent).toContain('RF45,000'); // 180,000 ÷ (2 days × 2 units)
    expect(receipt.textContent).toContain('RF180,000');
    expect(receipt.textContent).toContain('Approved');
    expect(receipt.textContent).toContain('0788654321');

    let modeWhilePrinting: string | undefined;
    const print = vi.spyOn(window, 'print').mockImplementation(() => {
      modeWhilePrinting = element().dataset['print'];
    });
    [...element().querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim() === 'Print receipt')!.click();
    expect(print).toHaveBeenCalledOnce();
    expect(modeWhilePrinting).toBe('receipt');

    window.dispatchEvent(new Event('afterprint'));
    expect(element().dataset['print']).toBeUndefined();
    print.mockRestore();
  });

  it('keeps contact details off the printed receipt until the booking is approved', async () => {
    await open(order());
    const receipt = element().querySelector('app-print-receipt')!;
    expect(receipt.textContent).toContain('Kigali Sound Co');
    expect(receipt.textContent).not.toContain('0788654321');
  });

  it('shows a not-found state for other renters’ bookings', async () => {
    await open(null, 404);
    expect(element().textContent).toContain('Booking not found');
  });
});
