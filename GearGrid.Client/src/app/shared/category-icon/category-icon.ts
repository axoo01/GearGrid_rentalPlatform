import { Component, computed, input } from '@angular/core';

type IconKind = 'tent' | 'audio' | 'power' | 'staging' | 'camera' | 'generic';

/** Line icon picked from a category name; used as the image placeholder on equipment cards. */
@Component({
  selector: 'app-category-icon',
  template: `
    <svg viewBox="0 0 24 24" aria-hidden="true">
      @switch (kind()) {
        @case ('tent') {
          <path d="M3 20h18M12 4 4 20M12 4l8 16M12 4v16m-3 0 3-6 3 6" />
        }
        @case ('audio') {
          <rect x="6" y="3" width="12" height="18" rx="2" />
          <circle cx="12" cy="14" r="3" />
          <circle cx="12" cy="7" r="0.8" />
        }
        @case ('power') {
          <path d="M13 2 5 14h6l-1 8 8-12h-6l1-8Z" />
        }
        @case ('staging') {
          <path d="m12 3 9 4.5-9 4.5-9-4.5L12 3Z" />
          <path d="m3 12 9 4.5 9-4.5M3 16.5 12 21l9-4.5" />
        }
        @case ('camera') {
          <rect x="3" y="6" width="13" height="12" rx="2" />
          <path d="m16 10 5-3v10l-5-3" />
        }
        @default {
          <rect x="4" y="4" width="16" height="16" rx="3" />
          <path d="M4 15l4-4 5 5 3-3 4 4" />
        }
      }
    </svg>
  `,
  styles: `
    :host { display: inline-flex; color: var(--text-tertiary); }
    svg { width: 100%; height: 100%; fill: none; stroke: currentColor; stroke-width: 1.4; stroke-linecap: round; stroke-linejoin: round; }
  `,
})
export class CategoryIcon {
  readonly category = input('');

  protected readonly kind = computed<IconKind>(() => {
    const name = this.category().toLowerCase();
    if (/tent|seat|chair|marquee/.test(name)) return 'tent';
    if (/audio|sound|light|speaker/.test(name)) return 'audio';
    if (/power|generator/.test(name)) return 'power';
    if (/stag|rig|truss/.test(name)) return 'staging';
    if (/camera|av|video|projector/.test(name)) return 'camera';
    return 'generic';
  });
}
