// The server can't read encrypted messages, so the app refuses severe terms (slurs, threats) on
// the phone before encrypting, using the same list the server enforces (get_blocked_terms, 0043).
import { supabase } from '../../../lib/supabase';

let cache: Promise<string[]> | null = null;

const LEET: Record<string, string> = { '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't', '8': 'b', '@': 'a', $: 's' };

/** Lower case, no accents, leetspeak as letters, everything else a single space. */
export function normaliseForCheck(text: string): string {
  return ` ${text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[0134578@$]/g, (c) => LEET[c] ?? c)
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/(.)\1{2,}/g, '$1$1')
    .trim()} `;
}

/** True when the text contains one of the terms as whole words (spaced-out letters included). */
export function containsBlockedTerm(text: string, terms: readonly string[]): boolean {
  const norm = normaliseForCheck(text);
  const squashed = ` ${norm.replace(/\b([a-z]) (?=[a-z]\b)/g, '$1').trim()} `;
  return terms.some((t) => {
    const term = ` ${t.trim().toLowerCase()} `;
    return term.trim().length > 0 && (norm.includes(term) || squashed.includes(term));
  });
}

export function loadBlockedTerms(): Promise<string[]> {
  if (!cache) {
    cache = Promise.resolve(supabase.rpc('get_blocked_terms')).then(
      ({ data, error }) => {
        if (error || !Array.isArray(data)) {
          cache = null;
          return [];
        }
        return (data as unknown[]).filter((x): x is string => typeof x === 'string');
      },
      () => {
        cache = null;
        return [];
      },
    );
  }
  return cache;
}

/** Refuses severe text before it's encrypted. Resolves true when it may be sent. */
export async function passesOnDeviceCheck(text: string): Promise<boolean> {
  const terms = await loadBlockedTerms();
  return !containsBlockedTerm(text, terms);
}
