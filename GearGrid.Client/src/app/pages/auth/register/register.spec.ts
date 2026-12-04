import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { authTokenInterceptor } from '../../../core/http/auth-token.interceptor';
import { TEST_API, authResponse } from '../../../testing/auth-testing';
import { Register } from './register';

describe('Register page', () => {
  let fixture: ComponentFixture<Register>;
  let element: HTMLElement;
  let backend: HttpTestingController;

  async function render(inputs: Record<string, string> = {}): Promise<void> {
    TestBed.configureTestingModule({
      imports: [Register],
      providers: [
        provideRouter([]),
        provideHttpClient(withInterceptors([authTokenInterceptor])),
        provideHttpClientTesting(),
      ],
    });
    backend = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(Register);
    for (const [name, value] of Object.entries(inputs)) {
      fixture.componentRef.setInput(name, value);
    }
    element = fixture.nativeElement;
    await fixture.whenStable();
  }

  function type(id: string, value: string): void {
    const input = element.querySelector<HTMLInputElement>(`#${id}`)!;
    input.value = value;
    input.dispatchEvent(new Event('input'));
    input.dispatchEvent(new Event('blur'));
  }

  function fillValid(): void {
    type('reg-name', 'Aline Uwase');
    type('reg-email', 'aline@geargrid.test');
    type('reg-phone', '0788 123 456');
    type('reg-password', 'secret12');
  }

  async function submit(): Promise<void> {
    element.querySelector<HTMLFormElement>('form')!.dispatchEvent(new Event('submit'));
    await fixture.whenStable();
  }

  beforeEach(() => localStorage.clear());
  afterEach(() => backend.verify());

  it('offers only Renter and Provider roles', async () => {
    await render();
    const values = [...element.querySelectorAll<HTMLInputElement>('input[type=radio]')].map((radio) => radio.value);
    expect(values).toEqual(['Renter', 'Provider']);
    expect(element.textContent).not.toContain('Admin');
  });

  it('preselects Provider from ?role=Provider', async () => {
    await render({ role: 'Provider' });
    expect(element.querySelector<HTMLInputElement>('input[value=Provider]')!.checked).toBe(true);
  });

  it('keeps the form short: four fields, no confirm password, and a Show toggle', async () => {
    await render();
    const fields = [...element.querySelectorAll<HTMLInputElement>('.ff__input')].map((input) => input.id);
    expect(fields).toEqual(['reg-name', 'reg-email', 'reg-phone', 'reg-password']);

    const password = element.querySelector<HTMLInputElement>('#reg-password')!;
    expect(password.type).toBe('password');
    element.querySelector<HTMLButtonElement>('.ff__action')!.click();
    await fixture.whenStable();
    expect(password.type).toBe('text');
  });

  it('rejects a password shorter than 6 characters without calling the API', async () => {
    await render();
    fillValid();
    type('reg-password', 'abc');
    await submit();

    expect(element.querySelector('#reg-password-error')?.textContent).toBeTruthy();
    backend.expectNone(`${TEST_API}/auth/register`);
  });

  it('shows required-field messages on an empty submit', async () => {
    await render();
    await submit();
    expect(element.textContent).toContain('Full name is required.');
    expect(element.textContent).toContain('Phone number is required.');
  });

  it('registers without sending confirmPassword and goes to the role landing route', async () => {
    await render();
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    fillValid();
    element.querySelector<HTMLInputElement>('input[value=Provider]')!.click();
    await submit();

    const request = backend.expectOne(`${TEST_API}/auth/register`);
    expect(request.request.body).toEqual({
      role: 'Provider',
      fullName: 'Aline Uwase',
      email: 'aline@geargrid.test',
      phoneNumber: '0788 123 456',
      password: 'secret12',
    });
    request.flush(authResponse('Provider'), { status: 201, statusText: 'Created' });
    await fixture.whenStable();

    expect(navigate).toHaveBeenCalledWith('/provider');
  });

  it('shows ProblemDetails field errors next to fields and the detail as an alert', async () => {
    await render();
    fillValid();
    await submit();
    backend.expectOne(`${TEST_API}/auth/register`).flush(
      {
        title: 'One or more validation errors occurred.',
        status: 400,
        errors: { phoneNumber: ['The PhoneNumber field is not a valid phone number.'] },
      },
      { status: 400, statusText: 'Bad Request' },
    );
    await fixture.whenStable();

    expect(element.querySelector('#reg-phone-error')?.textContent).toContain('not a valid phone number');
    expect(element.querySelector('[role=alert]')?.textContent).toContain('Please fix the highlighted fields.');

    fillValid();
    await submit();
    backend
      .expectOne(`${TEST_API}/auth/register`)
      .flush(
        { title: 'Conflict', status: 409, detail: 'An account with this email already exists.' },
        { status: 409, statusText: 'Conflict' },
      );
    await fixture.whenStable();

    expect(element.querySelector('[role=alert]')?.textContent).toContain('An account with this email already exists.');
  });
});
