/** Mirrors GearGrid.Api/DTOs/Common/PagedResult.cs. pageSize is clamped to 1..50 by the API. */
export interface PagedResult<T> {
  items: T[];
  page: number;
  pageSize: number;
  totalCount: number;
  /** 0 when there are no results. A page past the end returns empty items. */
  totalPages: number;
}
