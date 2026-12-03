import { Component, computed, inject, input } from '@angular/core';
import { effectiveStatus, formatCountdown, holdRemainingMs } from '../../core/booking/booking-status';
import { OrderStatus } from '../../core/booking/booking.models';
import { Clock } from '../../core/clock';

/**
 * Status dot + label using the `--status-<status>` tokens. For a Pending order with a hold deadline it
 * shows a live countdown and flips to Expired the moment the deadline passes.
 */
@Component({
  selector: 'app-status-badge',
  template: `
    <span class="badge" [attr.data-status]="shown().toLowerCase()">
      <span class="badge__dot" aria-hidden="true"></span>
      <span class="badge__label">{{ shown() }}</span>
    </span>
    @if (countdown(); as remaining) {
      <span class="badge__hold" role="timer" [attr.aria-label]="'Hold expires in ' + remaining">Hold expires in {{ remaining }}</span>
    }
  `,
  styles: `
    :host { display: inline-flex; flex-wrap: wrap; align-items: center; gap: var(--space-1) var(--space-3); }
    .badge {
      --dot: var(--status-pending);
      display: inline-flex; align-items: center; gap: var(--space-2);
      font-size: var(--fs-sm); font-weight: var(--fw-semibold); white-space: nowrap;
    }
    .badge__dot { width: 8px; height: 8px; border-radius: 50%; background: var(--dot); box-shadow: 0 0 0 3px color-mix(in srgb, var(--dot) 22%, transparent); }
    .badge[data-status='pending'] .badge__dot { background: transparent; border: 2px solid var(--dot); }
    .badge[data-status='approved'] { --dot: var(--status-approved); }
    .badge[data-status='active'] { --dot: var(--status-active); }
    .badge[data-status='completed'] { --dot: var(--status-completed); }
    .badge[data-status='rejected'] { --dot: var(--status-rejected); }
    .badge[data-status='cancelled'] { --dot: var(--status-cancelled); }
    .badge[data-status='expired'] { --dot: var(--status-expired); }
    .badge__hold { color: var(--status-pending); font-family: var(--font-mono); font-size: var(--fs-xs); white-space: nowrap; }
  `,
})
export class StatusBadge {
  private readonly clock = inject(Clock);

  readonly status = input.required<OrderStatus>();
  readonly expiresAt = input<string | null>(null);
  /** Show the ticking hold countdown for Pending orders. */
  readonly showCountdown = input(true);

  protected readonly shown = computed(() =>
    effectiveStatus({ status: this.status(), expiresAt: this.expiresAt() }, this.clock.now()),
  );

  protected readonly countdown = computed(() => {
    if (!this.showCountdown() || this.shown() !== 'Pending') {
      return null;
    }
    const remaining = holdRemainingMs(this.expiresAt(), this.clock.now());
    return remaining ? formatCountdown(remaining) : null;
  });
}
