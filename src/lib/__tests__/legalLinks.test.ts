import { DEFAULT_LEGAL_BASE_URL, DELETE_ACCOUNT_URL, PRIVACY_URL, TERMS_URL, legalUrls, normalizeLegalBaseUrl } from '../legalLinks';
import { isSafeExternalUrl } from '../links';

describe('legal links', () => {
  it('ships safe https defaults for every page', () => {
    for (const url of [PRIVACY_URL, TERMS_URL, DELETE_ACCOUNT_URL]) expect(isSafeExternalUrl(url)).toBe(true);
  });

  it('builds the three page URLs from a base URL', () => {
    expect(legalUrls('https://vinq.example.com/')).toEqual({
      privacy: 'https://vinq.example.com/privacy.html',
      terms: 'https://vinq.example.com/terms.html',
      deleteAccount: 'https://vinq.example.com/delete-account.html',
    });
    expect(legalUrls('https://user.github.io/repo').terms).toBe('https://user.github.io/repo/terms.html');
  });

  it('falls back to the default for empty or unsafe values', () => {
    for (const bad of [undefined, null, '', '   ', 'http://vinq.example.com', 'javascript:alert(1)', 'vinq://x', 'https://a.com?x=1']) {
      expect(normalizeLegalBaseUrl(bad)).toBe(DEFAULT_LEGAL_BASE_URL);
    }
  });
});
