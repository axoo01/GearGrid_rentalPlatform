import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { TEST_API } from '../../testing/auth-testing';
import { canCancel, effectiveStatus, formatCountdown, holdRemainingMs } from './booking-status';
import { BookingService } from './booking.service';

describe('BookingService', () => {
  let service: BookingService;
  let backend: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    service = TestBed.inject(BookingService);
    backend = TestBed.inject(HttpTestingController);
  });

  afterEach(() => backend.verify());

  it('posts quote requests', () => {
    service.quote({ equipmentId: 15, startDate: '2027-01-10', endDate: '2027-01-11', quantity: 2 }).subscribe();
    const request = backend.expectOne(`${TEST_API}/bookings/quote`);
    expect(request.request.method).toBe('POST');
    expect(request.request.body).toEqual({ equipmentId: 15, startDate: '2027-01-10', endDate: '2027-01-11', quantity: 2 });
    request.flush({});
  });

  it('creates a booking with only the fields the API accepts', () => {
    service.create('token-1', true).subscribe();
    const request = backend.expectOne(`${TEST_API}/bookings`);
    expect(request.request.body).toEqual({ snapshotToken: 'token-1', acceptTerms: true });
    request.flush({});
  });

  it('lists bookings with an optional status tab and paging', () => {
    service.getMine().subscribe();
    const all = backend.expectOne((req) => req.url === `${TEST_API}/bookings/my`);
    expect(all.request.params.has('status')).toBe(false);
    expect(all.request.params.get('page')).toBe('1');
    all.flush({});

    service.getMine('past', 3, 10).subscribe();
    const past = backend.expectOne((req) => req.url === `${TEST_API}/bookings/my`);
    expect(past.request.params.get('status')).toBe('past');
    expect(past.request.params.get('page')).toBe('3');
    expect(past.request.params.get('pageSize')).toBe('10');
    past.flush({});
  });

  it('reads the summary and a single order, and cancels', () => {
    service.getSummary().subscribe();
    backend.expectOne(`${TEST_API}/bookings/my/summary`).flush({});
    service.getById(41).subscribe();
    backend.expectOne(`${TEST_API}/bookings/41`).flush({});
    service.cancel(41).subscribe();
    const cancel = backend.expectOne(`${TEST_API}/bookings/41/cancel`);
    expect(cancel.request.method).toBe('POST');
    cancel.flush(null, { status: 204, statusText: 'No Content' });
  });
});

describe('booking status helpers', () => {
  const now = Date.parse('2026-12-03T10:00:00Z');
  const pending = { status: 'Pending' as const, expiresAt: '2026-12-03T10:24:30Z' };

  it('counts down a pending hold', () => {
    expect(holdRemainingMs(pending.expiresAt, now)).toBe(24.5 * 60 * 1000);
    expect(formatCountdown(24.5 * 60 * 1000)).toBe('24:30');
    expect(formatCountdown(999)).toBe('0:01');
  });

  it('shows Pending as Expired once the hold deadline passes', () => {
    expect(effectiveStatus(pending, now)).toBe('Pending');
    expect(effectiveStatus(pending, Date.parse('2026-12-03T10:24:30Z'))).toBe('Expired');
    expect(effectiveStatus({ status: 'Approved', expiresAt: pending.expiresAt }, now + 3_600_000)).toBe('Approved');
  });

  it('allows cancelling only while effectively pending', () => {
    expect(canCancel(pending, now)).toBe(true);
    expect(canCancel(pending, now + 30 * 60 * 1000)).toBe(false);
    expect(canCancel({ status: 'Approved', expiresAt: null }, now)).toBe(false);
  });
});
