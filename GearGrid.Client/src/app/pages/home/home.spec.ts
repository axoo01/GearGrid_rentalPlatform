import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { UserRole } from '../../core/auth/auth.models';
import { TEST_API, seedSession } from '../../testing/auth-testing';
import { listItem, page } from '../../testing/equipment-testing';
import { Home, pickFeatured } from './home';

describe('Home page', () => {
  let harness: RouterTestingHarness;
  let backend: HttpTestingController;

  async function open(role?: UserRole): Promise<HTMLElement> {
    localStorage.clear();
    if (role) {
      seedSession(role);
    }
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([{ path: '', component: Home }])],
    });
    backend = TestBed.inject(HttpTestingController);
    harness = await RouterTestingHarness.create();
    await harness.navigateByUrl('/');
    return harness.routeNativeElement as HTMLElement;
  }

  afterEach(() => backend.verify());

  it('features the tent, generator and projector, in that order', async () => {
    const element = await open();
    const request = backend.expectOne((req) => req.url === `${TEST_API}/equipment`);
    expect(request.request.params.get('sort')).toBe('newest');
    expect(request.request.params.get('pageSize')).toBe('50');
    request.flush(
      page([
        listItem({ equipmentId: 1, name: 'JBL Speaker with Mic M' }),
        listItem({ equipmentId: 2, name: 'HD Projector & Screen M' }),
        listItem({ equipmentId: 3, name: '3kVA Portable Generator M' }),
        listItem({ equipmentId: 4, name: '4×4m Event Tent M' }),
        listItem({ equipmentId: 5, name: 'Modular Stage Platform M' }),
      ]),
    );
    await harness.fixture.whenStable();

    const titles = [...element.querySelectorAll('app-equipment-card .card__title')].map((title) => title.textContent!.trim());
    expect(titles).toEqual(['4×4m Event Tent M', '3kVA Portable Generator M', 'HD Projector & Screen M']);
  });

  it('sends the hero search to /browse?q=', async () => {
    const element = await open();
    backend.expectOne((req) => req.url === `${TEST_API}/equipment`).flush(page([]));
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);

    const input = element.querySelector<HTMLInputElement>('#hero-q')!;
    input.value = '  generator ';
    input.dispatchEvent(new Event('input'));
    element.querySelector<HTMLFormElement>('.hero__search')!.dispatchEvent(new Event('submit', { cancelable: true }));

    expect(navigate).toHaveBeenCalledWith(['/browse'], { queryParams: { q: 'generator' } });
  });

  it('links the provider call-to-action to provider sign-up', async () => {
    const element = await open();
    backend.expectOne((req) => req.url === `${TEST_API}/equipment`).flush(page([]));
    await harness.fixture.whenStable();
    expect(element.querySelector('.provider-cta__button')!.getAttribute('href')).toBe('/register?role=Provider');
  });

  it('sends signed-in providers to their dashboard instead', async () => {
    const element = await open('Provider');
    backend.expectOne((req) => req.url === `${TEST_API}/equipment`).flush(page([]));
    await harness.fixture.whenStable();
    expect(element.querySelector('.provider-cta__button')!.getAttribute('href')).toBe('/provider');
  });

  it('fills missing picks with the newest other listings', () => {
    const items = [listItem({ equipmentId: 1, name: 'Speaker' }), listItem({ equipmentId: 2, name: 'Big tent' }), listItem({ equipmentId: 3, name: 'Truss' })];
    expect(pickFeatured(items).map((item) => item.equipmentId)).toEqual([2, 1, 3]);
    expect(pickFeatured([])).toEqual([]);
  });
});
