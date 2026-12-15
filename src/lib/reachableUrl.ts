// Supabase files (avatars) saved with the project's own *.supabase.co address can't load on Indian ISPs
// that block that domain. When the app talks to Supabase through the relay (EXPO_PUBLIC_SUPABASE_URL is
// not a supabase.co address), point those links at the relay instead. Anything else is left untouched.

const SUPABASE_FILE_RE = /^https:\/\/[a-z0-9]{20}\.supabase\.co(\/storage\/v1\/.*)$/;

/** `apiBase` is EXPO_PUBLIC_SUPABASE_URL. */
export function reachableUrl(url: string | null | undefined, apiBase: string): string | null | undefined {
  if (!url || !apiBase) return url;
  let base: URL;
  try {
    base = new URL(apiBase);
  } catch {
    return url;
  }
  if (base.protocol !== 'https:' || base.hostname.endsWith('.supabase.co')) return url;
  const m = SUPABASE_FILE_RE.exec(url);
  return m ? base.origin + m[1] : url;
}
