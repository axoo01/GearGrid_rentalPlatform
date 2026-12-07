import { DOCUMENT } from '@angular/common';
import { Component, DestroyRef, ElementRef, afterNextRender, inject, input, viewChild } from '@angular/core';
import { Router } from '@angular/router';
import { AuthService } from '../../core/auth/auth.service';
import { Home } from '../home/home';
import { AuthMode } from './auth-routing';
import { Login } from './login/login';
import { Register } from './register/register';

/**
 * /login and /register: the home page stays visible (inert) behind a dark overlay, with a compact glass
 * modal on top. The link under each form switches to the other without reloading the page behind.
 * Closing the modal (×, Escape or a click on the backdrop) goes back to the home page.
 */
@Component({
  selector: 'app-auth-page',
  imports: [Home, Login, Register],
  template: `
    <app-home inert aria-hidden="true" />

    <dialog #dialog class="auth-modal" aria-labelledby="auth-title" (cancel)="$event.preventDefault(); close()" (click)="onDialogClick($event)">
      <div class="auth-modal__body">
      <button type="button" class="auth-modal__close" aria-label="Close" (click)="close()">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
      </button>

      @if (mode() === 'register') {
        <app-register [returnUrl]="returnUrl()" [role]="role()" />
      } @else {
        <app-login [returnUrl]="returnUrl()" />
      }
      </div>
    </dialog>
  `,
  styleUrl: './auth-page.scss',
})
export class AuthPage {
  private readonly router = inject(Router);
  private readonly auth = inject(AuthService);
  private readonly document = inject(DOCUMENT);

  /** From the route matcher (`/login` or `/register`) and the query string. */
  readonly mode = input<AuthMode>('login');
  readonly returnUrl = input<string>();
  readonly role = input<string>();

  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');

  constructor() {
    // Lock page scroll while the modal is open.
    const root = this.document.documentElement;
    root.style.overflow = 'hidden';
    inject(DestroyRef).onDestroy(() => (root.style.overflow = ''));

    afterNextRender(() => {
      const dialog = this.dialog().nativeElement;
      if (typeof dialog.showModal === 'function') {
        dialog.showModal();
      } else {
        dialog.setAttribute('open', ''); // environments without <dialog> support (e.g. jsdom)
      }
    });
  }

  protected close(): void {
    this.auth.cancelMfa();
    void this.router.navigateByUrl('/');
  }

  /** A click on the dialog element itself (not its content) is a click on the backdrop. */
  protected onDialogClick(event: MouseEvent): void {
    if (event.target === this.dialog().nativeElement) {
      this.close();
    }
  }
}
