import { DestroyRef, Injectable, inject, signal } from '@angular/core';

/**
 * App-wide `now` signal that ticks once per second, for live countdowns. One interval serves every
 * consumer; it starts on first use.
 */
@Injectable({ providedIn: 'root' })
export class Clock {
  private readonly current = signal(Date.now());
  readonly now = this.current.asReadonly();

  constructor() {
    const timer = setInterval(() => this.current.set(Date.now()), 1000);
    inject(DestroyRef).onDestroy(() => clearInterval(timer));
  }

  /** Re-reads the time immediately (e.g. after the tab regains focus). */
  refresh(): void {
    this.current.set(Date.now());
  }
}
