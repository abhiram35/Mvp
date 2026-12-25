// Pure age / consent rules (no React, no Supabase). Tested in __tests__/logic.test.ts.
import type { AgeBand, AgeStatus, ConsentStatus } from '../../lib/ageGate';

export const MIN_AGE = 13;
export const ADULT_AGE = 18;
/** Recorded with the player's acceptance. Change it when site/terms.html or privacy.html change. */
export const TERMS_VERSION = '2026-12';
export const LINK_CODE_LENGTH = 10;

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
 * delete: the refused account still exists (deletion failed), or a new one was made to try again.
 * signOut: an older account on a shared phone; nothing of theirs is removed.
 */
export function refusalAction(
  refusal: Refusal | null,
  account: { uid: string; createdAt: string | undefined; hasProfile: boolean },
  now: number = Date.now(),
): 'none' | 'delete' | 'signOut' {
  if (!refusal) return 'none';
  if (refusal.uid === account.uid) return 'delete';
  // Another account on the same phone (often a parent on a shared family phone) is never deleted:
  // for 24 hours this phone just can't complete the age step, so a refused child can't retry with
  // a different birth year. A parent can approve from their own phone at any time.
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

const CONSENT: readonly ConsentStatus[] = ['not_required', 'pending', 'granted', 'revoked'];

function toStatus(row: Record<string, unknown> | null): AgeStatus {
  const band = row?.age_band === 'adult' || row?.age_band === 'teen' ? row.age_band : null;
  const consent = CONSENT.find((c) => c === row?.consent_status) ?? null;
  return { band, consent: band ? consent : null, source: 'server' };
}

/** From the get_my_profile() row. null when the row doesn't carry age fields (then ask get_my_consent). */
export function ageFromProfile(row: object | null): AgeStatus | null {
  return row && 'age_band' in row ? toStatus(row as Record<string, unknown>) : null;
}

export interface MyConsent {
  status: AgeStatus;
  parentName: string | null;
  codeExpiresAt: string | null;
}

export function parseConsent(data: unknown): MyConsent {
  const row = asObject(data);
  const parent = asObject(row?.parent);
  return {
    status: toStatus(row),
    parentName: typeof parent?.display_name === 'string' ? parent.display_name : null,
    codeExpiresAt: typeof row?.code_expires_at === 'string' ? row.code_expires_at : null,
  };
}

export interface LinkCode {
  code: string;
  expiresAt: string;
}

/** What complete_age_and_terms answers. `saved` is false while there is no player card to store it on. */
export function parseAgeResult(data: unknown): { band: AgeBand; consent: ConsentStatus; saved: boolean } | null {
  const row = asObject(data);
  const status = toStatus(row);
  return status.band && status.consent ? { band: status.band, consent: status.consent, saved: row?.saved !== false } : null;
}

/** approve_child_with_code returns (not raises) a wrong or expired code: {ok:false, error}. */
export function approvalError(data: unknown): string | null {
  const row = asObject(data);
  return row?.ok === false ? (typeof row.error === 'string' ? row.error : 'invalid_code') : null;
}

export function parseLinkCode(data: unknown): LinkCode | null {
  const row = asObject(data);
  return typeof row?.code === 'string' && typeof row.expires_at === 'string' ? { code: row.code, expiresAt: row.expires_at } : null;
}

export interface Child {
  child_id: string;
  username: string;
  display_name: string;
  avatar_url: string | null;
  granted_at: string | null;
  /** A revoked child stays listed so the parent can still delete the account. */
  revoked: boolean;
}

export function parseChildren(data: unknown): Child[] {
  if (!Array.isArray(data)) return [];
  return data.flatMap((item) => {
    const r = asObject(item);
    if (typeof r?.child_id !== 'string') return [];
    const username = typeof r.username === 'string' ? r.username : '';
    return [{
      child_id: r.child_id,
      username,
      display_name: typeof r.display_name === 'string' && r.display_name ? r.display_name : username,
      avatar_url: typeof r.avatar_url === 'string' ? r.avatar_url : null,
      granted_at: typeof r.granted_at === 'string' ? r.granted_at : null,
      revoked: r.consent_status === 'revoked',
    }];
  });
}

// ── Parent link codes ───────────────────────────────────────────────────────
/** What the parent types: any case, spaces or dashes. */
export function normalizeLinkCode(input: string): string {
  return input.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, LINK_CODE_LENGTH);
}

/** "ABCDE23456" → "ABCDE 23456" (easier to read out). */
export function formatLinkCode(code: string): string {
  return normalizeLinkCode(code).replace(/^(.{5})(.+)$/, '$1 $2');
}

export function secondsLeft(expiresAt: string | null | undefined, now: number = Date.now()): number {
  const at = expiresAt ? Date.parse(expiresAt) : NaN;
  return Number.isFinite(at) ? Math.max(0, Math.floor((at - now) / 1000)) : 0;
}

/** 90061 → "25:01:01", 605 → "10:05". */
export function formatCountdown(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const pad = (n: number) => String(n).padStart(2, '0');
  const h = Math.floor(s / 3600);
  const rest = `${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}`;
  return h > 0 ? `${h}:${rest}` : rest;
}

/** A saved code is still good if it hasn't expired and it is the one the server is holding. */
export function isStoredCodeCurrent(stored: LinkCode, serverExpiresAt: string | null | undefined, now: number = Date.now()): boolean {
  if (!serverExpiresAt || secondsLeft(stored.expiresAt, now) === 0) return false;
  return Math.abs(Date.parse(serverExpiresAt) - Date.parse(stored.expiresAt)) < 2000;
}
