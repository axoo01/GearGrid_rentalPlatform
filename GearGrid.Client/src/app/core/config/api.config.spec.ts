import { TestBed } from '@angular/core/testing';
import { API_BASE_URL, API_ORIGIN, RUNTIME_CONFIG, loadRuntimeConfig, resolveApiBaseUrl } from './api.config';

function fakeFetch(status: number, body: unknown): typeof fetch {
  return (async () => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status })) as typeof fetch;
}

describe('runtime API configuration', () => {
  it('uses the build setting when there is no config.json', () => {
    TestBed.configureTestingModule({});
    expect(TestBed.inject(API_BASE_URL)).toBe('http://localhost:5249/api');
  });

  it('uses apiBaseUrl from config.json, without a trailing slash, for the API and image origin', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: RUNTIME_CONFIG, useValue: { apiBaseUrl: 'https://api.geargrid.example/api/' } }],
    });
    expect(TestBed.inject(API_BASE_URL)).toBe('https://api.geargrid.example/api');
    expect(TestBed.inject(API_ORIGIN)).toBe('https://api.geargrid.example');
  });

  it('turns the production setting /api into an address on the site itself', () => {
    expect(resolveApiBaseUrl('/api', 'https://geargrid.example')).toBe('https://geargrid.example/api');
  });

  it('reads config.json and ignores a missing, broken or unsafe file', async () => {
    expect(await loadRuntimeConfig(fakeFetch(200, { apiBaseUrl: 'https://api.x.example/api' }))).toEqual({
      apiBaseUrl: 'https://api.x.example/api',
    });
    expect(await loadRuntimeConfig(fakeFetch(404, ''))).toEqual({});
    expect(await loadRuntimeConfig(fakeFetch(200, 'not json'))).toEqual({});
    expect(await loadRuntimeConfig(fakeFetch(200, { apiBaseUrl: 'javascript:alert(1)' }))).toEqual({});
    expect(await loadRuntimeConfig((async () => Promise.reject(new Error('offline'))) as typeof fetch)).toEqual({});
  });
});
