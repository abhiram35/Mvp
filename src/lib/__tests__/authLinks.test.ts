import {
  CANONICAL_AUTH_CALLBACK,
  oauthDisplayName,
  parseAuthCallback,
  parseAuthProviders,
  suggestUsername,
  visibleProviders,
} from '../authLinks';

const CODE = '3f1c9a52-8d3e-4b7a-9c41-0a6f2d7e5b18';

describe('parseAuthProviders', () => {
  it('reads a comma list, ignoring case, spaces, unknown names and duplicates', () => {
    expect(parseAuthProviders('discord,google,apple')).toEqual(['discord', 'google', 'apple']);
    expect(parseAuthProviders(' Google , DISCORD,google,facebook,')).toEqual(['google', 'discord']);
  });

  it('is empty when unset or blank, so no button shows', () => {
    expect(parseAuthProviders(undefined)).toEqual([]);
    expect(parseAuthProviders('')).toEqual([]);
    expect(parseAuthProviders(' , ')).toEqual([]);
  });

  it('shows Apple on iOS only', () => {
    expect(visibleProviders(['discord', 'apple'], 'ios')).toEqual(['discord', 'apple']);
    expect(visibleProviders(['discord', 'apple'], 'android')).toEqual(['discord']);
  });
});

describe('parseAuthCallback', () => {
  it('extracts the PKCE code from our callback', () => {
    expect(parseAuthCallback(`vinq://auth/callback?code=${CODE}`)).toEqual({ kind: 'code', code: CODE });
    expect(parseAuthCallback(`VINQ://auth/callback/?code=${CODE}&state=x#frag`)).toEqual({ kind: 'code', code: CODE });
    expect(parseAuthCallback(`${CANONICAL_AUTH_CALLBACK}?foo=1&code=${CODE}`)).toEqual({ kind: 'code', code: CODE });
  });

  it('accepts the runtime dev redirect only when it is passed in', () => {
    const dev = 'exp://192.168.1.5:8081/--/auth/callback';
    expect(parseAuthCallback(`${dev}?code=${CODE}`)).toBeNull();
    expect(parseAuthCallback(`${dev}?code=${CODE}`, [dev])).toEqual({ kind: 'code', code: CODE });
    expect(parseAuthCallback(`exp://evil.example/--/auth/callback?code=${CODE}`, [dev])).toBeNull();
  });

  it('rejects other schemes, hosts and paths', () => {
    const bad = [
      `https://auth/callback?code=${CODE}`,
      `https://evil.example/auth/callback?code=${CODE}`,
      `vinq://auth/callback/extra?code=${CODE}`,
      `vinq://auth/callback/../clips/1?code=${CODE}`,
      `vinq://auth/callbacks?code=${CODE}`,
      `vinq://evil/callback?code=${CODE}`,
      `vinq://user@auth/callback?code=${CODE}`,
      `vinq:///auth/callback?code=${CODE}`,
      `vinq://clips/abc?code=${CODE}`,
      `javascript:alert(1)//vinq://auth/callback?code=${CODE}`,
      `vinq://auth/callback?code=${CODE} x`,
      `vinq://auth\\callback?code=${CODE}`,
      '/auth/callback?code=' + CODE,
      '',
    ];
    for (const url of bad) expect(parseAuthCallback(url)).toBeNull();
    expect(parseAuthCallback(null)).toBeNull();
    expect(parseAuthCallback(42)).toBeNull();
    expect(parseAuthCallback(`vinq://auth/callback?code=${CODE}${'a'.repeat(2000)}`)).toBeNull();
  });

  it('rejects a missing, malformed or token-style response', () => {
    expect(parseAuthCallback('vinq://auth/callback')).toBeNull();
    expect(parseAuthCallback('vinq://auth/callback?code=')).toBeNull();
    expect(parseAuthCallback('vinq://auth/callback?code=short')).toBeNull();
    expect(parseAuthCallback('vinq://auth/callback?code=abc<script>def')).toBeNull();
    expect(parseAuthCallback('vinq://auth/callback#access_token=abc123456789&refresh_token=xyz')).toBeNull();
  });

  it('maps provider errors to fixed copy and never shows text from the link', () => {
    expect(parseAuthCallback('vinq://auth/callback?error=access_denied&error_description=User+cancelled%20the%20login')).toEqual({
      kind: 'error',
      message: 'Sign-in was cancelled. Please try again.',
    });
    expect(parseAuthCallback('vinq://auth/callback#error=server_error&error_description=Oops')).toEqual({
      kind: 'error',
      message: 'The sign-in service had a problem. Please try again in a moment.',
    });
    // A crafted link cannot put its own words on a Vinq screen.
    expect(
      parseAuthCallback('vinq://auth/callback?error=x&error_description=Account+suspended,+appeal+at+evil.example'),
    ).toEqual({ kind: 'error', message: 'Sign-in was cancelled or failed. Please try again.' });
    // Inherited property names are not treated as known codes.
    expect(parseAuthCallback('vinq://auth/callback?error=constructor')).toEqual({
      kind: 'error',
      message: 'Sign-in was cancelled or failed. Please try again.',
    });
  });

  it('an error wins over a code', () => {
    expect(parseAuthCallback(`vinq://auth/callback?code=${CODE}&error=access_denied`)?.kind).toBe('error');
  });
});

describe('onboarding suggestions from OAuth metadata', () => {
  it('uses the first usable name', () => {
    expect(oauthDisplayName({ full_name: '  Riya Sharma ' })).toBe('Riya Sharma');
    expect(oauthDisplayName({ name: '', user_name: 'riya99' })).toBe('riya99');
    expect(oauthDisplayName(null)).toBe('');
    expect(oauthDisplayName({ full_name: 'x'.repeat(100) })).toHaveLength(40);
  });

  it('suggests a valid username or nothing', () => {
    expect(suggestUsername({ full_name: 'Riya Sharma' })).toBe('riya_sharma');
    expect(suggestUsername({ name: 'José Ñandú!!' })).toBe('jose_nandu');
    expect(suggestUsername({ name: 'A very very long gamer tag indeed' }).length).toBeLessThanOrEqual(20);
    expect(suggestUsername({ name: 'ab' })).toBe('');
    expect(suggestUsername({ name: '日本語' })).toBe('');
    expect(suggestUsername(undefined)).toBe('');
  });
});
