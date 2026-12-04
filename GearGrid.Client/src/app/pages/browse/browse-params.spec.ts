import { convertToParamMap } from '@angular/router';
import { DEFAULT_FILTERS, normalizeFilters, parseBrowseParams, toBrowseQueryParams, toEquipmentQuery } from './browse-params';

describe('browse URL params', () => {
  it('omits defaults from the URL', () => {
    expect(toBrowseQueryParams(DEFAULT_FILTERS, 1)).toEqual({});
  });

  it('round-trips every filter through the URL', () => {
    const filters = { q: 'tent', category: '2', city: 'Kigali', min: '10000', max: '90000', inStockOnly: false, sort: 'price-asc' as const };
    const params = toBrowseQueryParams(filters, 3);
    expect(params).toEqual({ q: 'tent', category: '2', city: 'Kigali', min: '10000', max: '90000', inStock: 'false', sort: 'price-asc', page: '3' });
    expect(parseBrowseParams(convertToParamMap(params))).toEqual({ filters, page: 3 });
  });

  it('ignores malformed values', () => {
    const state = parseBrowseParams(convertToParamMap({ category: 'abc', min: '-5', sort: 'cheapest', page: '0' }));
    expect(state).toEqual({ filters: DEFAULT_FILTERS, page: 1 });
  });

  it('maps state to the API query', () => {
    const query = toEquipmentQuery({ filters: { ...DEFAULT_FILTERS, category: '4', min: '0' }, page: 2 });
    expect(query).toMatchObject({ categoryId: 4, minPrice: 0, inStockOnly: true, sort: 'newest', page: 2, pageSize: 12 });
    expect(query.keyword).toBeUndefined();
  });

  it('normalizes form values from number inputs', () => {
    expect(normalizeFilters({ q: '  speaker ', min: 5000, max: null, inStockOnly: true, sort: 'name' })).toMatchObject({
      q: 'speaker',
      min: '5000',
      max: '',
      sort: 'name',
    });
  });
});
