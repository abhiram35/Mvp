// Social sign-in. Discord and Google use Supabase OAuth with PKCE in the system browser; Apple uses
// the native sheet and signInWithIdToken. All three end in a normal Supabase session: the root
// layout guard then sends a brand-new player (no profile yet) through the usual onboarding.
import * as Crypto from 'expo-crypto';
import * as AppleAuthentication from 'expo-apple-authentication';
import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';
import { AUTH_CALLBACK_PATH, parseAuthCallback, parseAuthProviders, visibleProviders, type SocialProvider } from '../../lib/authLinks';
import { isSafeExternalUrl } from '../../lib/links';
import { errorMessage, supabase } from '../../lib/supabase';
import { Platform } from 'react-native';

/** Providers switched on for this build (EXPO_PUBLIC_AUTH_PROVIDERS) and valid on this OS. */
export function enabledSocialProviders(): SocialProvider[] {
  // Must be a literal `process.env.EXPO_PUBLIC_*` access so Expo inlines it at build time.
  return visibleProviders(parseAuthProviders(process.env.EXPO_PUBLIC_AUTH_PROVIDERS), Platform.OS);
}

/** Where the provider sends the player back: vinq://auth/callback (exp://…/--/auth/callback in Expo Go). */
export function authRedirectUrl(): string {
  return Linking.createURL(AUTH_CALLBACK_PATH);
}

export type SocialSignInResult = 'signed_in' | 'cancelled';

// The same redirect can reach us twice on Android (the auth session AND the deep link route).
// A PKCE code works once, so everyone asking to exchange the same code shares one request.
const exchanges = new Map<string, Promise<void>>();

function exchangeOnce(code: string): Promise<void> {
  const existing = exchanges.get(code);
  if (existing) return existing;
  const run = (async () => {
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (error) throw error;
  })();
  exchanges.set(code, run);
  // Keep a finished exchange around briefly so a late duplicate does not try the used code again.
  void run.then(
    () => setTimeout(() => exchanges.delete(code), 60_000),
    () => exchanges.delete(code),
  );
  return run;
}

/**
 * Finishes an OAuth redirect: validates the URL (only our scheme and the auth/callback path), then
 * trades its one-time code for a session. Throws a readable Error when it is not ours or the provider failed.
 */
export async function completeOAuthRedirect(url: string): Promise<void> {
  const parsed = parseAuthCallback(url, [authRedirectUrl()]);
  if (!parsed) throw new Error("That sign-in link isn't valid. Please try again.");
  if (parsed.kind === 'error') throw new Error(parsed.message);
  try {
    await exchangeOnce(parsed.code);
  } catch (e) {
    throw new Error(errorMessage(e));
  }
}

/** Discord / Google: opens the provider in the system browser and comes back with a session. */
export async function signInWithOAuthProvider(provider: Exclude<SocialProvider, 'apple'>): Promise<SocialSignInResult> {
  const redirectTo = authRedirectUrl();
  const { data, error } = await supabase.auth.signInWithOAuth({ provider, options: { redirectTo, skipBrowserRedirect: true } });
  if (error) throw new Error(errorMessage(error));
  if (!isSafeExternalUrl(data?.url)) throw new Error("Couldn't start sign-in. Please try again.");
  const result = await WebBrowser.openAuthSessionAsync(data.url, redirectTo);
  if (result.type !== 'success') return 'cancelled'; // closed the browser / dismissed
  await completeOAuthRedirect(result.url);
  return 'signed_in';
}

/** True when this device can show the native Sign in with Apple sheet. */
export async function isAppleSignInAvailable(): Promise<boolean> {
  if (Platform.OS !== 'ios') return false;
  try {
    return await AppleAuthentication.isAvailableAsync();
  } catch {
    return false;
  }
}

/** Sign in with Apple (iOS): native sheet, then the identity token goes to Supabase. */
export async function signInWithApple(): Promise<SocialSignInResult> {
  // Nonce: Apple puts SHA-256(nonce) inside the identity token and Supabase checks it against the raw
  // nonce, so a leaked token cannot be replayed in another sign-in.
  const rawNonce = Crypto.randomUUID() + Crypto.randomUUID();
  const hashedNonce = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, rawNonce);
  let credential: AppleAuthentication.AppleAuthenticationCredential;
  try {
    credential = await AppleAuthentication.signInAsync({
      requestedScopes: [AppleAuthentication.AppleAuthenticationScope.FULL_NAME, AppleAuthentication.AppleAuthenticationScope.EMAIL],
      nonce: hashedNonce,
    });
  } catch (e) {
    if ((e as { code?: string } | null)?.code === 'ERR_REQUEST_CANCELED') return 'cancelled';
    throw new Error("Couldn't sign in with Apple. Please try again.");
  }
  if (!credential.identityToken) throw new Error("Couldn't sign in with Apple. Please try again.");
  const { error } = await supabase.auth.signInWithIdToken({ provider: 'apple', token: credential.identityToken, nonce: rawNonce });
  if (error) throw new Error(errorMessage(error));
  // Apple only shares the name on the very first sign-in: keep it so onboarding can pre-fill it.
  const name = [credential.fullName?.givenName, credential.fullName?.familyName].filter(Boolean).join(' ').trim();
  if (name) await supabase.auth.updateUser({ data: { full_name: name } }).catch(() => undefined);
  return 'signed_in';
}
