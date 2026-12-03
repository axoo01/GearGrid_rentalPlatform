import { DOCUMENT, Injectable, computed, effect, inject, signal } from '@angular/core';

export type Theme = 'dark' | 'light';

const STORAGE_KEY = 'gg.theme';
const THEME_COLORS: Record<Theme, string> = { dark: '#0b0c10', light: '#f3f4f7' };

/**
 * Dark/Light theme state. Dark is the default; the choice is persisted in localStorage and applied
 * as `<html data-theme="...">`. index.html applies the saved theme before first paint to avoid a flash.
 */
@Injectable({ providedIn: 'root' })
export class ThemeService {
  private readonly document = inject(DOCUMENT);
  private readonly current = signal<Theme>(this.readSavedTheme());

  readonly theme = this.current.asReadonly();
  readonly isDark = computed(() => this.current() === 'dark');

  constructor() {
    effect(() => this.apply(this.current()));
  }

  toggle(): void {
    this.current.update((theme) => (theme === 'dark' ? 'light' : 'dark'));
  }

  set(theme: Theme): void {
    this.current.set(theme);
  }

  private apply(theme: Theme): void {
    const root = this.document.documentElement;
    root.setAttribute('data-theme', theme);
    this.document.querySelector('meta[name="theme-color"]')?.setAttribute('content', THEME_COLORS[theme]);

    try {
      localStorage.setItem(STORAGE_KEY, theme);
    } catch {
      // Storage unavailable; the theme still applies for this visit.
    }
  }

  private readSavedTheme(): Theme {
    try {
      return localStorage.getItem(STORAGE_KEY) === 'light' ? 'light' : 'dark';
    } catch {
      return 'dark';
    }
  }
}
