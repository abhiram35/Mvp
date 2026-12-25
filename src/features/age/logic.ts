// Pure age rules (no React, no Supabase). Tested in __tests__/logic.test.ts.
import type { AgeBand, AgeStatus } from '../../lib/ageGate';

export const MIN_AGE = 13;
export const ADULT_AGE = 18;
/** Recorded with the player's acceptance. Change it when site/terms.html or privacy.html change. */
export const TERMS_VERSION = '2026-12';

/**
 * Age in whole years from birth month and year (month 1–12). We never ask for the day, so the
 * birthday counts as the LAST day of the birth month: nobody is treated as older than they are.
 */
export function ageOn(birthYear: number, birthMonth: number, now: Date = new Date()): number {
  const year = now.getFullYear();
  const month = now.getMonth() + 1;
  // Same rule as the server: the birthday has only passed once the birth month is over.
  const hadBirthday = month > birthMonth;
  return year - birthYear - (hadBirthday ? 0 : 1);
}

export function ageBandFor(birthYear: number, birthMonth: number, now: Date = new Date()): AgeBand | 'under_13' {
  const age = ageOn(birthYear, birthMonth, now);
  if (age < MIN_AGE) return 'under_13';
  return age < ADULT_AGE ? 'teen' : 'adult';
}

/** Newest first. No cut-off at 13: the picker must not reveal which answers are accepted. */
export function birthYears(now: Date = new Date()): number[] {
  return Array.from({ length: 101 }, (_, i) => now.getFullYear() - i);
}

/** A birth month that hasn't happened yet is a typo. */
export function isFutureBirth(birthYear: number, birthMonth: number, now: Date = new Date()): boolean {
  return birthYear > now.getFullYear() || (birthYear === now.getFullYear() && birthMonth > now.getMonth() + 1);
}

// ── Under-13 refusal, remembered on this phone ──────────────────────────────
/** How long this phone refuses another try, so a different birth year can't be entered straight away. */
export const UNDER_AGE_BLOCK_MS = 24 * 60 * 60 * 1000;

export interface Refusal {
  at: number;
  /** The account that was refused. */
  uid: string | null;
}

/**
 * What the age step does on a phone with a remembered refusal.
 * delete: the refused account still exists (its deletion failed).
 * signOut: any other account on this phone; nothing of theirs is removed.
 */
export function refusalAction(
  refusal: Refusal | null,
  account: { uid: string; createdAt: string | undefined; hasProfile: boolean },
  now: number = Date.now(),
): 'none' | 'delete' | 'signOut' {
  if (!refusal) return 'none';
  if (refusal.uid === account.uid) return 'delete';
  // Another account on the same phone (a shared family phone, say) is never deleted: for 24 hours
  // this phone just can't complete the age step, so a refused child can't retry with a different
  // birth year.
  return now - refusal.at >= UNDER_AGE_BLOCK_MS ? 'none' : 'signOut';
}

// ── Route guard ─────────────────────────────────────────────────────────────
export type Gate = 'signedOut' | 'age' | 'onboarding' | 'app';

/** The age step is shown only when we actually know it is missing (never just because we're offline). */
export function needsAgeStep(age: AgeStatus): boolean {
  return age.band === null && (age.source === 'server' || age.source === 'cache');
}

export function gateFor(s: { signedIn: boolean; hasProfile: boolean; age: AgeStatus }): Gate {
  if (!s.signedIn) return 'signedOut';
  if (needsAgeStep(s.age)) return 'age';
  return s.hasProfile ? 'app' : 'onboarding';
}

// ── Server payloads ─────────────────────────────────────────────────────────
function asObject(data: unknown): Record<string, unknown> | null {
  let v: unknown = Array.isArray(data) ? data[0] : data;
  if (typeof v === 'string') {
    try {
      v = JSON.parse(v) as unknown;
    } catch {
      return null;
    }
  }
  return typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}

function toStatus(row: Record<string, unknown> | null): AgeStatus {
  const band = row?.age_band === 'adult' || row?.age_band === 'teen' ? row.age_band : null;
  return { band, source: 'server' };
}

/** From the get_my_profile() row. null when the row doesn't carry age fields (then ask the server). */
export function ageFromProfile(row: object | null): AgeStatus | null {
  return row && 'age_band' in row ? toStatus(row as Record<string, unknown>) : null;
}

/** The age band in a get_safety_prefs() answer (players without a card yet have none). */
export function parseAgeStatus(data: unknown): AgeStatus {
  return toStatus(asObject(data));
}

/** What complete_age_and_terms answers. `saved` is false while there is no player card to store it on. */
export function parseAgeResult(data: unknown): { band: AgeBand; saved: boolean } | null {
  const row = asObject(data);
  const { band } = toStatus(row);
  return band ? { band, saved: row?.saved !== false } : null;
}
