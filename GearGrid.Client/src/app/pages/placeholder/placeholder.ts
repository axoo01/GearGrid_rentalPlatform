import { Component, input } from '@angular/core';

/** Temporary page for routes whose feature checkpoint hasn't landed yet. Inputs come from route data. */
@Component({
  selector: 'app-placeholder',
  template: `
    <section class="container page">
      @if (eyebrow()) {
        <p class="eyebrow">{{ eyebrow() }}</p>
      }
      <h1>{{ heading() }}</h1>
      <div class="glass note">
        <p>{{ note() }}</p>
      </div>
    </section>
  `,
  styles: `
    .page { padding-block: var(--space-7); }
    .eyebrow { color: var(--text-tertiary); font-size: var(--fs-sm); }
    h1 { font-size: var(--fs-2xl); }
    .note { margin-top: var(--space-5); padding: var(--space-5); color: var(--text-secondary); }
  `,
})
export class Placeholder {
  readonly eyebrow = input<string>();
  readonly heading = input('Coming soon');
  readonly note = input('');
}
