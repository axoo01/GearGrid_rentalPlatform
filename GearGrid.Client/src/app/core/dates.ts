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
