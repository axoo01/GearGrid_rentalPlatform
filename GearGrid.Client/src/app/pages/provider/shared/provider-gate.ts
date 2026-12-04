import { Component, input } from '@angular/core';
import { RouterLink } from '@angular/router';

/**
 * Explains why provider equipment/orders are unavailable: 404 = no company profile yet,
 * 409 = company not approved yet. Anything else shows the API message with a retry.
 */
@Component({
  selector: 'app-provider-gate',
  imports: [RouterLink],
  template: `
    <div class="state glass" role="alert">
      @switch (code()) {
        @case (404) {
          <h2>Create your company profile first</h2>
          <p>Renters see your company details on every listing. Set up your profile to start adding equipment.</p>
          <a class="btn btn--primary" routerLink="/provider">Set up company profile</a>
        }
        @case (409) {
          <h2>Waiting for approval</h2>
          <p>An admin is reviewing your company. You can manage equipment and orders once it is approved.</p>
          <a class="btn" routerLink="/provider">View company status</a>
        }
        @default {
          <h2>Something went wrong</h2>
          <p>{{ message() }}</p>
          <ng-content />
        }
      }
    </div>
  `,
})
export class ProviderGate {
  readonly code = input.required<number>();
  readonly message = input('');
}
