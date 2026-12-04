import { Component, computed, inject, input } from '@angular/core';
import { effectiveStatus, formatCountdown, holdRemainingMs } from '../../core/booking/booking-status';
import { OrderStatus } from '../../core/booking/booking.models';
import { Clock } from '../../core/clock';

/**
 * Status dot + label using the `--status-<status>` tokens (order, company verification or equipment status). For a Pending order with a hold deadline it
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
    .badge[data-status='available'] { --dot: var(--status-available); }
    .badge[data-status='rented'] { --dot: var(--status-rented); }
    .badge[data-status='maintenance'] { --dot: var(--status-maintenance); }
    .badge__hold { color: var(--status-pending); font-family: var(--font-mono); font-size: var(--fs-xs); white-space: nowrap; }
  `,
})
export class StatusBadge {
  private readonly clock = inject(Clock);

  /** Any status string: order (Pending…Expired), company (Pending/Approved/Rejected) or equipment (Available/Rented/Maintenance). */
  readonly status = input.required<string>();
  readonly expiresAt = input<string | null>(null);
  /** Show the ticking hold countdown for Pending orders. */
  readonly showCountdown = input(true);

  /** Only order holds expire; other statuses are shown as given. */
  protected readonly shown = computed<string>(() =>
    this.expiresAt()
      ? effectiveStatus({ status: this.status() as OrderStatus, expiresAt: this.expiresAt() }, this.clock.now())
      : this.status(),
  );

  protected readonly countdown = computed(() => {
    if (!this.showCountdown() || this.shown() !== 'Pending') {
      return null;
    }
    const remaining = holdRemainingMs(this.expiresAt(), this.clock.now());
    return remaining ? formatCountdown(remaining) : null;
  });
}
