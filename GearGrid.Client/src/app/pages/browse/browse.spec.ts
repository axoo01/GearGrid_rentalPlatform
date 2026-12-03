import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, TestRequest, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { TEST_API } from '../../testing/auth-testing';
import { listItem, page, wait } from '../../testing/equipment-testing';
import { Browse, FILTER_DEBOUNCE_MS } from './browse';

describe('Browse page', () => {
  let harness: RouterTestingHarness;
  let backend: HttpTestingController;
  let router: Router;

  async function open(url: string): Promise<void> {
    localStorage.clear();
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([{ path: 'browse', component: Browse }])],
    });
    backend = TestBed.inject(HttpTestingController);
    router = TestBed.inject(Router);
    harness = await RouterTestingHarness.create();
    await harness.navigateByUrl(url);
    backend.expectOne(`${TEST_API}/equipment/categories`).flush([
      { categoryId: 1, categoryName: 'Audio & Lighting' },
      { categoryId: 2, categoryName: 'Tents & Seating' },
    ]);
    backend.expectOne(`${TEST_API}/equipment/cities`).flush(['Kigali', 'Musanze']);
  }

  const searchRequest = (): TestRequest => backend.expectOne((req) => req.url === `${TEST_API}/equipment`);
  const element = () => harness.routeNativeElement as HTMLElement;

  afterEach(() => backend.verify());

  it('searches with the filters from the URL and renders cards without asset codes', async () => {
    await open('/browse?q=speaker&category=1&city=Kigali&inStock=false&sort=price-desc&page=2');
    const request = searchRequest();
    expect(request.request.params.get('keyword')).toBe('speaker');
    expect(request.request.params.get('categoryId')).toBe('1');
    expect(request.request.params.get('city')).toBe('Kigali');
    expect(request.request.params.get('inStockOnly')).toBe('false');
    expect(request.request.params.get('sort')).toBe('price-desc');
    expect(request.request.params.get('page')).toBe('2');
    request.flush(page([listItem()], { page: 2, totalCount: 13, totalPages: 2 }));
    await harness.fixture.whenStable();

    const card = element().querySelector('app-equipment-card')!;
    expect(card.textContent).toContain('JBL PRX815 powered speaker');
    expect(card.textContent).toContain('Kigali Sound Co · Kigali');
    expect(card.textContent).toContain('RF45,000');
    expect(card.textContent).not.toMatch(/KSC-|asset|serial/i);
    expect(element().querySelector<HTMLSelectElement>('#f-category')!.value).toBe('1');
    expect(element().textContent).toContain('Showing 13–13 of 13');
  });

  it('shows active filters as removable chips', async () => {
    await open('/browse?q=tent&category=2&city=Musanze');
    searchRequest().flush(page([]));
    await harness.fixture.whenStable();

    const chips = [...element().querySelectorAll('.chip')].map((chip) => chip.textContent?.trim());
    expect(chips).toEqual(['“tent”', 'Tents & Seating', 'Musanze']);

    element().querySelector<HTMLButtonElement>('[aria-label="Remove filter Tents & Seating"]')!.click();
    await harness.fixture.whenStable();
    expect(router.url).toBe('/browse?q=tent&city=Musanze');
    searchRequest().flush(page([]));
  });

  it('debounces typing into the URL and resets to page 1', async () => {
    await open('/browse?page=3');
    searchRequest().flush(page([]));
    await harness.fixture.whenStable();

    const input = element().querySelector<HTMLInputElement>('#f-q')!;
    input.value = 'gen';
    input.dispatchEvent(new Event('input'));
    input.value = 'generator';
    input.dispatchEvent(new Event('input'));
    expect(router.url).toBe('/browse?page=3');

    await wait(FILTER_DEBOUNCE_MS + 50);
    await harness.fixture.whenStable();
    expect(router.url).toBe('/browse?q=generator');
    expect(searchRequest().request.params.get('keyword')).toBe('generator');
  });

  it('does not search when the minimum price exceeds the maximum', async () => {
    await open('/browse');
    searchRequest().flush(page([]));
    await harness.fixture.whenStable();

    const min = element().querySelector<HTMLInputElement>('#f-min')!;
    const max = element().querySelector<HTMLInputElement>('#f-max')!;
    min.value = '90000';
    min.dispatchEvent(new Event('input'));
    max.value = '10000';
    max.dispatchEvent(new Event('input'));
    await wait(FILTER_DEBOUNCE_MS + 50);
    await harness.fixture.whenStable();

    expect(router.url).toBe('/browse');
    expect(element().textContent).toContain("Minimum price can't be higher than the maximum.");
  });

  it('pages through results via the URL', async () => {
    await open('/browse?city=Kigali');
    searchRequest().flush(page([listItem()], { totalCount: 30, totalPages: 3 }));
    await harness.fixture.whenStable();

    element().querySelector<HTMLButtonElement>('[aria-label="Page 2"]')!.click();
    await harness.fixture.whenStable();
    expect(router.url).toBe('/browse?city=Kigali&page=2');
    searchRequest().flush(page([listItem()], { page: 2, totalCount: 30, totalPages: 3 }));
  });

  it('offers a retry when the catalog fails to load', async () => {
    await open('/browse');
    searchRequest().flush({ detail: 'Database unavailable.' }, { status: 500, statusText: 'Server Error' });
    await harness.fixture.whenStable();
    expect(element().textContent).toContain('Database unavailable.');

    element().querySelector<HTMLButtonElement>('.state .btn')!.click();
    await harness.fixture.whenStable();
    searchRequest().flush(page([listItem()]));
  });
});
