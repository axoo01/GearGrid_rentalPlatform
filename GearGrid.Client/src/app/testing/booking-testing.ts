import { Provider, signal } from '@angular/core';
import { BookingOrder, BookingSummary, QuoteResponse } from '../core/booking/booking.models';
import { Clock } from '../core/clock';

/** A controllable Clock: tests move time forward with `advance(ms)` instead of waiting. */
export class FakeClock {
  private readonly current = signal(Date.parse('2026-12-03T10:00:00Z'));
  readonly now = this.current.asReadonly();
  advance(ms: number): void {
    this.current.update((time) => time + ms);
  }
  set(time: number): void {
    this.current.set(time);
  }
  refresh(): void {}
}

export function provideFakeClock(clock = new FakeClock()): { clock: FakeClock; provider: Provider } {
  return { clock, provider: { provide: Clock, useValue: clock } };
}

export function order(overrides: Partial<BookingOrder> = {}): BookingOrder {
  return {
    orderId: 41,
    orderReference: 'GG-261203-K7P2QD',
    equipmentId: 15,
    equipmentName: 'JBL PRX815 powered speaker',
    equipmentImageUrl: null,
    categoryName: 'Audio & Lighting',
    companyName: 'Kigali Sound Co',
    companyCity: 'Kigali',
    companyPhysicalAddress: 'KN 5 Rd, Kiyovu, Kigali',
    companyPhone: '0788654321',
    companyEmail: 'bookings@kigalisound.test',
    quantity: 2,
    startDate: '2026-12-19T00:00:00',
    endDate: '2026-12-20T00:00:00',
    totalDays: 2,
    totalAmount: 180000,
    status: 'Pending',
    expiresAt: '2026-12-03T10:25:00Z',
    providerNotes: null,
    createdAt: '2026-12-03T09:55:00Z',
    agreementText: 'RENTAL AGREEMENT — GG-261203-K7P2QD\n\nRefundable security deposit: 200,000.00',
    renterAccepted: true,
    acceptedAt: '2026-12-03T09:55:00Z',
    ...overrides,
  };
}

export function summary(overrides: Partial<BookingSummary> = {}): BookingSummary {
  return { awaitingProvider: 1, upcomingAndActive: 1, totalBookings: 4, confirmedSpend: 680000, nextUp: null, ...overrides };
}

export function quote(overrides: Partial<QuoteResponse> = {}): QuoteResponse {
  return {
    dailyRate: 45000,
    days: 2,
    subtotal: 180000,
    deposit: 200000,
    total: 380000,
    agreementText: 'RENTAL AGREEMENT — GG-261203-ABCDEF\n\nPROVIDER TERMS AND CONDITIONS\n1. Return clean.',
    snapshotToken: 'snapshot-token-1',
    ...overrides,
  };
}
