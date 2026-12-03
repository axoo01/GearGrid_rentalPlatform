import { ParamMap, Params } from '@angular/router';
import { EQUIPMENT_SORTS, EquipmentQuery, EquipmentSort } from '../../core/equipment/equipment.models';

/**
 * Browse filters as they live in the URL (`/browse?q=tent&category=2&city=Kigali&min=10000&max=90000
 * &inStock=false&sort=price-asc&page=2`). The URL is the single source of truth, so back/forward and
 * shared links restore the exact view. Defaults are omitted from the URL.
 */
export interface BrowseFilters {
  q: string;
  category: string;
  city: string;
  min: string;
  max: string;
  inStockOnly: boolean;
  sort: EquipmentSort;
}

export interface BrowseState {
  filters: BrowseFilters;
  page: number;
}

export const PAGE_SIZE = 12;

export const DEFAULT_FILTERS: BrowseFilters = {
  q: '',
  category: '',
  city: '',
  min: '',
  max: '',
  inStockOnly: true,
  sort: 'newest',
};

const SORT_VALUES = new Set<string>(EQUIPMENT_SORTS.map((sort) => sort.value));

export function parseBrowseParams(params: ParamMap): BrowseState {
  const text = (key: string) => (params.get(key) ?? '').trim();
  const positiveInt = (key: string) => (/^\d+$/.test(text(key)) && Number(text(key)) > 0 ? text(key) : '');
  const amount = (key: string) => (/^\d+(\.\d+)?$/.test(text(key)) ? text(key) : '');
  const sort = text('sort');
  const page = Number(text('page'));

  return {
    filters: {
      q: text('q'),
      category: positiveInt('category'),
      city: text('city'),
      min: amount('min'),
      max: amount('max'),
      inStockOnly: text('inStock') !== 'false',
      sort: SORT_VALUES.has(sort) ? (sort as EquipmentSort) : 'newest',
    },
    page: Number.isInteger(page) && page > 1 ? page : 1,
  };
}

/** Query params for router navigation; non-default values only. */
export function toBrowseQueryParams(filters: BrowseFilters, page = 1): Params {
  const params: Params = {};
  if (filters.q.trim()) params['q'] = filters.q.trim();
  if (filters.category) params['category'] = filters.category;
  if (filters.city) params['city'] = filters.city;
  if (filters.min !== '') params['min'] = filters.min;
  if (filters.max !== '') params['max'] = filters.max;
  if (!filters.inStockOnly) params['inStock'] = 'false';
  if (filters.sort !== 'newest') params['sort'] = filters.sort;
  if (page > 1) params['page'] = String(page);
  return params;
}

export function toEquipmentQuery(state: BrowseState): EquipmentQuery {
  const { filters, page } = state;
  return {
    keyword: filters.q || undefined,
    categoryId: filters.category ? Number(filters.category) : undefined,
    city: filters.city || undefined,
    minPrice: filters.min !== '' ? Number(filters.min) : undefined,
    maxPrice: filters.max !== '' ? Number(filters.max) : undefined,
    inStockOnly: filters.inStockOnly,
    sort: filters.sort,
    page,
    pageSize: PAGE_SIZE,
  };
}

/** Normalizes raw form values (numbers from number inputs, untrimmed text) into BrowseFilters. */
export function normalizeFilters(raw: Partial<Record<keyof BrowseFilters, unknown>>): BrowseFilters {
  const str = (value: unknown) => (value === null || value === undefined ? '' : String(value).trim());
  const amount = (value: unknown) => {
    const text = str(value);
    return text !== '' && Number.isFinite(Number(text)) && Number(text) >= 0 ? String(Number(text)) : '';
  };
  const sort = str(raw.sort);
  return {
    q: str(raw.q),
    category: str(raw.category),
    city: str(raw.city),
    min: amount(raw.min),
    max: amount(raw.max),
    inStockOnly: raw.inStockOnly !== false,
    sort: SORT_VALUES.has(sort) ? (sort as EquipmentSort) : 'newest',
  };
}

export function sameFilters(a: BrowseFilters, b: BrowseFilters): boolean {
  return (Object.keys(a) as (keyof BrowseFilters)[]).every((key) => a[key] === b[key]);
}
