import { Alert } from 'react-native';
import { isSafeExternalUrl, safeOpenUrl } from './links';

/**
 * Public legal pages (privacy policy, terms, account deletion). The HTML lives in `site/` and is hosted
 * on any static host (GitHub Pages, Cloudflare Pages); see docs/launch/README.md.
 *
 * Set EXPO_PUBLIC_LEGAL_BASE_URL (in .env and the EAS environments) to the address where `site/` is
 * hosted, e.g. https://vinq.example.com. The default is the GitHub Pages address of this repository,
 * which only works once GitHub Pages is switched on for it. The same URLs go into the Play Console
 * (privacy policy field, Data safety → account deletion link), so keep them stable.
 */
export const DEFAULT_LEGAL_BASE_URL = 'https://abhiram35.github.io/Mvp';

/** Trims trailing slashes; falls back to the default for anything that is not a plain https URL. */
export function normalizeLegalBaseUrl(value: string | undefined | null): string {
  const trimmed = (value ?? '').trim().replace(/\/+$/, '');
  if (!trimmed || /[?#]/.test(trimmed) || !isSafeExternalUrl(trimmed)) return DEFAULT_LEGAL_BASE_URL;
  return trimmed;
}

export interface LegalUrls {
  privacy: string;
  terms: string;
  deleteAccount: string;
}

export function legalUrls(base: string | undefined | null): LegalUrls {
  const root = normalizeLegalBaseUrl(base);
  return {
    privacy: `${root}/privacy.html`,
    terms: `${root}/terms.html`,
    deleteAccount: `${root}/delete-account.html`,
  };
}

// Must be a literal `process.env.EXPO_PUBLIC_*` access so Expo inlines it at build time.
const URLS = legalUrls(process.env.EXPO_PUBLIC_LEGAL_BASE_URL);

export const LEGAL_BASE_URL = normalizeLegalBaseUrl(process.env.EXPO_PUBLIC_LEGAL_BASE_URL);
export const PRIVACY_URL = URLS.privacy;
export const TERMS_URL = URLS.terms;
export const DELETE_ACCOUNT_URL = URLS.deleteAccount;

async function openLegalPage(url: string, title: string): Promise<void> {
  if (!(await safeOpenUrl(url))) {
    Alert.alert(`Couldn't open the ${title}`, `You can read it at ${url.replace('https://', '')}`);
  }
}

export const openPrivacyPolicy = () => openLegalPage(PRIVACY_URL, 'Privacy Policy');
export const openTerms = () => openLegalPage(TERMS_URL, 'Terms of Service');
export const openDeleteAccountPage = () => openLegalPage(DELETE_ACCOUNT_URL, 'account deletion page');
