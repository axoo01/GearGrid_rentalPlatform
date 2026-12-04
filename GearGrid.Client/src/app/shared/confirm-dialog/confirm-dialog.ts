import { Component, ElementRef, effect, input, output, viewChild } from '@angular/core';

/**
 * Modal confirmation on the native <dialog> element (built-in focus trap, Escape to close, backdrop).
 * Open it by setting `open` to true; it emits `confirmed` or `dismissed`. Extra content (e.g. a note field)
 * can be projected between the message and the actions.
 */
@Component({
  selector: 'app-confirm-dialog',
  template: `
    <dialog #dialog class="dialog glass" (close)="onNativeClose()" (click)="onBackdropClick($event)" [attr.aria-labelledby]="titleId" [attr.aria-describedby]="messageId">
      <h2 [id]="titleId">{{ heading() }}</h2>
      <p [id]="messageId">{{ message() }}</p>
      <ng-content />
      @if (error()) {
        <p class="alert" role="alert">{{ error() }}</p>
      }
      <div class="dialog__actions">
        <button type="button" class="btn" (click)="dismiss()" [disabled]="busy()">{{ dismissLabel() }}</button>
        <button type="button" class="btn dialog__confirm" [class.btn--danger]="danger()" [class.btn--primary]="!danger()" (click)="confirmed.emit()" [disabled]="busy() || confirmDisabled()">
          {{ busy() ? busyLabel() : confirmLabel() }}
        </button>
      </div>
    </dialog>
  `,
  styles: `
    .dialog {
      width: min(calc(100vw - 2 * var(--gutter)), 420px);
      padding: var(--space-5);
      color: var(--text-primary);
      background: var(--glass-bg-thick);
      box-shadow: var(--glass-inner-glow), var(--glass-shadow-lg);
    }
    .dialog::backdrop { background: var(--scrim); backdrop-filter: blur(4px); }
    .dialog[open] { animation: dialog-in var(--dur-base) var(--ease-spring); }
    h2 { font-size: var(--fs-lg); }
    p { margin-top: var(--space-2); color: var(--text-secondary); }
    .alert { color: var(--text-primary); }
    .dialog__actions { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: var(--space-2); margin-top: var(--space-5); }
    .btn--danger { border-color: transparent; background: var(--danger); color: var(--text-on-danger); }
    @keyframes dialog-in { from { opacity: 0; transform: scale(0.96); } }
  `,
})
export class ConfirmDialog {
  private static nextId = 0;
  protected readonly titleId = `confirm-title-${ConfirmDialog.nextId}`;
  protected readonly messageId = `confirm-message-${ConfirmDialog.nextId++}`;

  readonly open = input(false);
  readonly heading = input('Are you sure?');
  readonly message = input('');
  readonly confirmLabel = input('Confirm');
  readonly dismissLabel = input('Keep it');
  readonly busyLabel = input('Working…');
  readonly busy = input(false);
  /** Disable the confirm button (e.g. until a required note is entered in projected content). */
  readonly confirmDisabled = input(false);
  readonly danger = input(false);
  readonly error = input<string | null>(null);

  readonly confirmed = output<void>();
  readonly dismissed = output<void>();

  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');

  constructor() {
    effect(() => {
      const dialog = this.dialog().nativeElement;
      if (this.open() && !dialog.open) {
        if (typeof dialog.showModal === 'function') {
          dialog.showModal();
        } else {
          dialog.setAttribute('open', ''); // environments without <dialog> support (e.g. jsdom)
        }
      } else if (!this.open() && dialog.open) {
        if (typeof dialog.close === 'function') {
          dialog.close();
        } else {
          dialog.removeAttribute('open');
        }
      }
    });
  }

  protected dismiss(): void {
    if (!this.busy()) {
      this.dismissed.emit();
    }
  }

  /** Escape key (native close) while still open from our side → treat as dismiss. */
  protected onNativeClose(): void {
    if (this.open()) {
      this.dismiss();
    }
  }

  /** Clicks on the backdrop land on the <dialog> element itself. */
  protected onBackdropClick(event: MouseEvent): void {
    if (event.target === this.dialog().nativeElement) {
      this.dismiss();
    }
  }
}
