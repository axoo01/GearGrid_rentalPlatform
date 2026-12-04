import { Component, ViewEncapsulation, input } from '@angular/core';

/**
 * The "paper" receipt: the one deliberate non-glass surface, used for quotes and bookings.
 * The host carries a `filter: drop-shadow()` so the shadow follows the perforated (masked) bottom
 * edge; a box-shadow on the masked element itself would be clipped away by the mask.
 *
 * Content is projected; use the `.receipt__*` helper classes for the standard layout.
 */
@Component({
  selector: 'app-receipt',
  template: `<div class="receipt"><ng-content /></div>`,
  styleUrl: './receipt.scss',
  encapsulation: ViewEncapsulation.None,
  host: {
    '[class.receipt-host--tilted]': 'tilted()',
  },
})
export class Receipt {
  /** Slight rotation, for decorative use (e.g. the home hero). */
  readonly tilted = input(false);
}
