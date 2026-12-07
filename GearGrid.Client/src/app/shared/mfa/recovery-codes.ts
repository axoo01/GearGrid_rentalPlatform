import { Component, computed, input, output, signal } from '@angular/core';

/**
 * Shows new recovery codes once, with Copy and Download, and asks the user to confirm they saved them
 * before continuing (the codes can't be shown again; only hashes are stored).
 */
@Component({
  selector: 'app-recovery-codes',
  template: `
    <div class="codes" role="group" aria-labelledby="recovery-codes-title">
      <p class="codes__lede" id="recovery-codes-title">
        Each code signs you in once if you lose your phone. Store them somewhere safe, like a password manager.
        <strong>You won't see them again.</strong>
      </p>

      <ol class="codes__list" aria-label="Recovery codes">
        @for (code of codes(); track code) {
          <li><code>{{ code }}</code></li>
        }
      </ol>

      <div class="codes__tools">
        <button type="button" class="btn" (click)="copy()">{{ copied() ? 'Copied' : 'Copy codes' }}</button>
        <a class="btn" [href]="downloadHref()" download="geargrid-recovery-codes.txt">Download .txt</a>
      </div>

      <label class="codes__ack">
        <input type="checkbox" [checked]="saved()" (change)="saved.set($any($event.target).checked)" />
        I've saved these recovery codes
      </label>

      <button type="button" class="btn btn--primary btn--block" [disabled]="!saved()" (click)="done.emit()">
        {{ continueLabel() }}
      </button>
    </div>
  `,
  styles: `
    :host { display: block; }
    .codes { display: grid; gap: var(--space-3); }
    .codes__lede { color: var(--text-secondary); font-size: var(--fs-sm); }
    .codes__lede strong { color: var(--text-primary); font-weight: var(--fw-semibold); }
    .codes__list {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: var(--space-2) var(--space-4);
      margin: 0;
      padding: var(--space-4);
      border: 1px solid var(--glass-border);
      border-radius: var(--radius-md);
      background: var(--glass-bg-thin);
      list-style: none;
    }
    .codes__list code {
      font-family: var(--font-mono);
      font-size: var(--fs-md);
      letter-spacing: 0.04em;
      font-variant-numeric: tabular-nums;
    }
    .codes__tools { display: flex; flex-wrap: wrap; gap: var(--space-2); }
    .codes__ack {
      display: flex;
      align-items: center;
      gap: var(--space-2);
      color: var(--text-secondary);
      font-size: var(--fs-sm);
      cursor: pointer;
    }
    .codes__ack input { width: 18px; height: 18px; accent-color: var(--accent-primary); }
  `,
})
export class RecoveryCodes {
  readonly codes = input.required<string[]>();
  readonly continueLabel = input('Continue');
  readonly done = output<void>();

  protected readonly saved = signal(false);
  protected readonly copied = signal(false);

  protected readonly downloadHref = computed(
    () =>
      'data:text/plain;charset=utf-8,' +
      encodeURIComponent(
        `GearGrid recovery codes\nEach code works once. Keep them private.\n\n${this.codes().join('\n')}\n`,
      ),
  );

  protected async copy(): Promise<void> {
    try {
      await navigator.clipboard.writeText(this.codes().join('\n'));
      this.copied.set(true);
    } catch {
      // Clipboard blocked: the codes are still visible and downloadable.
    }
  }
}
