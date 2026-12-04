import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { authTokenInterceptor } from '../../../core/http/auth-token.interceptor';
import { TEST_API, authResponse } from '../../../testing/auth-testing';
import { Login } from './login';

describe('Login page', () => {
  let fixture: ComponentFixture<Login>;
  let element: HTMLElement;
  let backend: HttpTestingController;
  let navigate: ReturnType<typeof vi.spyOn>;

  async function render(returnUrl?: string): Promise<void> {
    TestBed.configureTestingModule({
      imports: [Login],
      providers: [
        provideRouter([]),
        provideHttpClient(withInterceptors([authTokenInterceptor])),
        provideHttpClientTesting(),
      ],
    });
    backend = TestBed.inject(HttpTestingController);
    navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    fixture = TestBed.createComponent(Login);
    if (returnUrl) {
      fixture.componentRef.setInput('returnUrl', returnUrl);
    }
    element = fixture.nativeElement;
    await fixture.whenStable();
  }

  function type(id: string, value: string): void {
    const input = element.querySelector<HTMLInputElement>(`#${id}`)!;
    input.value = value;
    input.dispatchEvent(new Event('input'));
  }

  async function submit(): Promise<void> {
    element.querySelector<HTMLFormElement>('form')!.dispatchEvent(new Event('submit'));
    await fixture.whenStable();
  }

  beforeEach(() => localStorage.clear());
  afterEach(() => backend.verify());

  it('validates before calling the API', async () => {
    await render();
    await submit();
    expect(element.textContent).toContain('Email is required.');
    expect(element.textContent).toContain('Password is required.');
    backend.expectNone(`${TEST_API}/auth/login`);
  });

  it('redirects to returnUrl after logging in', async () => {
    await render('/rentals');
    type('login-email', 'aline@geargrid.test');
    type('login-password', 'secret12');
    await submit();
    backend.expectOne(`${TEST_API}/auth/login`).flush(authResponse('Renter'));
    await fixture.whenStable();

    expect(navigate).toHaveBeenCalledWith('/rentals');
  });

  it('redirects admins to /admin when there is no returnUrl', async () => {
    await render();
    type('login-email', 'admin@geargrid.com');
    type('login-password', 'Admin@123');
    await submit();
    backend.expectOne(`${TEST_API}/auth/login`).flush(authResponse('Admin'));
    await fixture.whenStable();

    expect(navigate).toHaveBeenCalledWith('/admin');
  });

  it('shows the ProblemDetails detail for bad credentials', async () => {
    await render();
    type('login-email', 'aline@geargrid.test');
    type('login-password', 'wrong-password');
    await submit();
    backend
      .expectOne(`${TEST_API}/auth/login`)
      .flush(
        { title: 'Unauthorized', status: 401, detail: 'Invalid email or password.' },
        { status: 401, statusText: 'Unauthorized' },
      );
    await fixture.whenStable();

    expect(element.querySelector('[role=alert]')?.textContent).toContain('Invalid email or password.');
    expect(element.querySelector<HTMLButtonElement>('button[type=submit]')!.disabled).toBe(false);
    expect(navigate).not.toHaveBeenCalled();
  });
});
