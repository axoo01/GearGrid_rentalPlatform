import { ParamMap } from '@angular/router';

/** `?page=` as a whole number ≥ 1 (anything else is page 1). */
export function pageParam(params: ParamMap): number {
  const page = Number(params.get('page'));
  return Number.isInteger(page) && page > 1 ? page : 1;
}

/** How long the users search waits after typing before updating the URL. */
export const SEARCH_DEBOUNCE_MS = 350;
