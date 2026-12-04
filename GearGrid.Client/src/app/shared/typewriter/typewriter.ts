import { Component, DestroyRef, afterNextRender, inject, input, linkedSignal, signal } from '@angular/core';

/** Timings in ms. Exported for tests. */
export const TYPEWRITER_TIMING = { type: 70, erase: 35, hold: 2200, gap: 300 } as const;

/**
 * Types each word, holds it, erases it and moves on to the next, in a loop. The first word is shown in
 * full on first paint, so the heading reads correctly before (and without) the animation.
 *
 * Purely visual: the host is aria-hidden, so the parent must give screen readers the full text
 * (e.g. a visually hidden sentence). With prefers-reduced-motion the first word stays still.
 */
@Component({
  selector: 'app-typewriter',
  template: `{{ text() }}<span class="caret" [class.caret--idle]="!animating()"></span>`,
  host: { 'aria-hidden': 'true' },
  styles: `
    :host {
      white-space: pre-wrap;
    }

    .caret {
      display: inline-block;
      width: 0.07em;
      height: 0.9em;
      margin-left: 0.06em;
      border-radius: 1px;
      background: currentColor;
      vertical-align: -0.08em;
      animation: blink 1s steps(1) infinite;
    }

    .caret--idle {
      display: none;
    }

    @keyframes blink {
      50% {
        opacity: 0;
      }
    }
  `,
})
export class Typewriter {
  readonly words = input.required<readonly string[]>();

  /** Starts as the first word; the loop writes to it. */
  protected readonly text = linkedSignal(() => this.words()[0] ?? '');
  protected readonly animating = signal(false);

  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor() {
    inject(DestroyRef).onDestroy(() => clearTimeout(this.timer));

    // Start the loop only in the browser, after first paint.
    afterNextRender(() => {
      const reduceMotion = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (this.words().length > 1 && !reduceMotion) {
        this.animating.set(true);
        this.schedule(() => this.erase(0), TYPEWRITER_TIMING.hold);
      }
    });
  }

  private erase(index: number): void {
    const current = this.text();
    if (current.length > 0) {
      this.text.set(current.slice(0, -1));
      this.schedule(() => this.erase(index), TYPEWRITER_TIMING.erase);
      return;
    }
    const next = (index + 1) % this.words().length;
    this.schedule(() => this.type(next), TYPEWRITER_TIMING.gap);
  }

  private type(index: number): void {
    const word = this.words()[index];
    const current = this.text();
    if (current.length < word.length) {
      this.text.set(word.slice(0, current.length + 1));
      this.schedule(() => this.type(index), TYPEWRITER_TIMING.type);
      return;
    }
    this.schedule(() => this.erase(index), TYPEWRITER_TIMING.hold);
  }

  private schedule(step: () => void, delay: number): void {
    this.timer = setTimeout(step, delay);
  }
}
