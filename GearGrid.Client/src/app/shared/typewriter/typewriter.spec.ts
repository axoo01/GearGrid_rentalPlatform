import { TestBed } from '@angular/core/testing';
import { TYPEWRITER_TIMING, Typewriter } from './typewriter';

describe('Typewriter', () => {
  const { type, erase, hold, gap } = TYPEWRITER_TIMING;

  function render(words: string[]) {
    const fixture = TestBed.createComponent(Typewriter);
    fixture.componentRef.setInput('words', words);
    fixture.detectChanges();
    const text = () => {
      fixture.detectChanges();
      return (fixture.nativeElement as HTMLElement).textContent!.trim();
    };
    return { fixture, text };
  }

  beforeEach(() => vi.useFakeTimers());

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('shows the first word in full, hidden from screen readers', () => {
    const { fixture, text } = render(['tents', 'stages']);
    expect(text()).toBe('tents');
    expect((fixture.nativeElement as HTMLElement).getAttribute('aria-hidden')).toBe('true');
  });

  it('erases the word after the hold, then types the next one and loops', () => {
    const { text } = render(['ab', 'xyz']);

    vi.advanceTimersByTime(hold - 1);
    expect(text()).toBe('ab');
    vi.advanceTimersByTime(1);
    expect(text()).toBe('a');
    vi.advanceTimersByTime(erase);
    expect(text()).toBe('');

    vi.advanceTimersByTime(erase + gap);
    expect(text()).toBe('x');
    vi.advanceTimersByTime(type * 2);
    expect(text()).toBe('xyz');

    // Hold "xyz", erase it one letter at a time, pause, and start over with "ab".
    vi.advanceTimersByTime(type + hold + erase * 3 + gap + type);
    expect(text()).toBe('ab');
  });

  it('keeps the first word still when the user prefers reduced motion', () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('reduce') }));
    const { text } = render(['tents', 'stages']);

    vi.advanceTimersByTime(hold * 5);
    expect(text()).toBe('tents');
  });
});
