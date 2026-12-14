import { initSentry, isSentryEnabled, releaseName, scrubEvent, scrubString, wrapRoot } from '../sentry';

describe('Sentry scrubbing', () => {
  it('redacts emails, JWTs, bearer tokens and token query values', () => {
    // Fake token assembled at runtime so secret scanners don't flag a literal JWT in the repo.
    const jwt = ['eyJhbGciOiJIUzI1NiJ9', 'eyJzdWIiOiIxMjM0NTYifQ', 'abcdefghijk'].join('.');
    expect(scrubString('mail me at a.b+c@example.com please')).not.toContain('example.com');
    expect(scrubString(`failed with ${jwt}`)).not.toContain('eyJ');
    expect(scrubString('Authorization: Bearer abc.def-123')).toBe('Authorization: Bearer [redacted]');
    expect(scrubString('https://x.co/cb?refresh_token=SECRET&ok=1')).toBe('https://x.co/cb?refresh_token=[redacted]&ok=1');
  });

  it('removes user, auth headers, cookies, request bodies and user text', () => {
    const event = scrubEvent({
      user: { id: '1', email: 'a@b.co', ip_address: '1.2.3.4' },
      message: 'bad thing for a@b.co',
      request: {
        url: 'https://p.supabase.co/rest/v1/x?apikey=KEY&email=a@b.co',
        headers: { Authorization: 'Bearer abc', apikey: 'KEY', Accept: 'application/json' },
        cookies: { s: '1' },
        data: { text: 'hi' },
        query_string: 'a=1',
      },
      exception: { values: [{ value: 'token=abc failed' }] },
      breadcrumbs: [
        { category: 'ui.input', message: 'typed hello' },
        { category: 'console', message: 'log' },
        { category: 'fetch', message: 'GET', data: { url: 'u', body: 'secret text', access_token: 'zzz', status: 500 } },
      ],
      extra: { caption: 'my clip', count: 2 },
    });
    expect(event.user).toBeUndefined();
    expect(event.message).not.toContain('a@b.co');
    expect(event.request?.headers).toEqual({ Accept: 'application/json' });
    expect(event.request?.cookies).toBeUndefined();
    expect(event.request?.data).toBeUndefined();
    expect(event.request?.query_string).toBeUndefined();
    expect(event.request?.url).toBe('https://p.supabase.co/rest/v1/x');
    expect(event.exception?.values?.[0]?.value).toBe('token=[redacted] failed');
    expect(event.breadcrumbs).toHaveLength(1);
    expect(event.breadcrumbs?.[0]?.data).toEqual({ url: 'u', body: '[redacted]', access_token: '[redacted]', status: 500 });
    expect(event.extra).toEqual({ caption: '[redacted]', count: 2 });
  });

  it('is a no-op without a DSN and tags releases with the app version', () => {
    initSentry();
    expect(isSentryEnabled()).toBe(false);
    const C = () => null;
    expect(wrapRoot(C)).toBe(C);
    expect(releaseName()).toMatch(/^vinq@.+/);
  });
});
