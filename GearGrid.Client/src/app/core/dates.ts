/** Local calendar date as `yyyy-MM-dd` (rental dates are calendar dates with no time zone). */
export function toDateOnly(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

export function todayDateOnly(): string {
  return toDateOnly(new Date());
}

/** Inclusive day count between two `yyyy-MM-dd` dates (same day = 1), or 0 if invalid/reversed. */
export function inclusiveDays(start: string, end: string): number {
  const from = Date.parse(`${start}T00:00:00`);
  const to = Date.parse(`${end}T00:00:00`);
  if (!Number.isFinite(from) || !Number.isFinite(to) || to < from) {
    return 0;
  }
  return Math.round((to - from) / 86_400_000) + 1;
}

export function isDateOnly(value: unknown): value is string {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value));
}

const DAY_MONTH = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' });
const DAY_MONTH_YEAR = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
const WEEKDAY_DATE = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
const DATE_TIME = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});

/** Parses an API calendar date (`2027-01-10` or `2027-01-10T00:00:00`) as a local date. */
export function parseCalendarDate(value: string): Date {
  const [year, month, day] = value.slice(0, 10).split('-').map(Number);
  return new Date(year, month - 1, day);
}

/** `5 Dec – 7 Dec 2026` (year shown once, on the end date). */
export function formatDateRange(start: string, end: string, withWeekday = false): string {
  const from = parseCalendarDate(start);
  const to = parseCalendarDate(end);
  if (withWeekday) {
    return `${WEEKDAY_DATE.format(from)} – ${WEEKDAY_DATE.format(to)}`;
  }
  const startText = from.getFullYear() === to.getFullYear() ? DAY_MONTH.format(from) : DAY_MONTH_YEAR.format(from);
  return `${startText} – ${DAY_MONTH_YEAR.format(to)}`;
}

/** UTC timestamp (`...Z`) shown in the viewer's local time: `25 Nov 2026, 17:40`. */
export function formatTimestamp(utc: string | null | undefined): string {
  if (!utc) {
    return '';
  }
  const time = Date.parse(utc);
  return Number.isFinite(time) ? DATE_TIME.format(new Date(time)) : '';
}
