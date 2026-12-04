import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { UserRole } from '../../core/auth/auth.models';
import { TEST_API, seedSession } from '../../testing/auth-testing';
import { listItem, page } from '../../testing/equipment-testing';
import { Home } from './home';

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

  it('loads the three newest items as featured rentals', async () => {
    const element = await open();
    const request = backend.expectOne((req) => req.url === `${TEST_API}/equipment`);
    expect(request.request.params.get('sort')).toBe('newest');
    expect(request.request.params.get('pageSize')).toBe('3');
    request.flush(page([listItem(), listItem({ equipmentId: 2, name: 'Marquee tent' }), listItem({ equipmentId: 3, name: 'Box truss' })]));
    await harness.fixture.whenStable();

    expect(element.querySelectorAll('app-equipment-card').length).toBe(3);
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
});
