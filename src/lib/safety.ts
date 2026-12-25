// "Safety & content" preferences (migration 0021) shared by every screen that shows user text or
// media: the language filter, the sensitive-content cover and who may message me. No Supabase /
// React Native here (features/safety/prefs.ts loads and saves), so the rules are unit-tested.
import { useCallback, useSyncExternalStore } from 'react';
import type { AgeBand } from './ageGate';
import { useT } from './i18n';
import { playerName } from './players';
import { BUNDLED_WORDS, createMasker } from './textFilter';

export type DmPolicy = 'everyone' | 'friends';

/** What get_safety_prefs() answers. */
export interface SafetyPrefs {
  filterLanguage: boolean;
  showSensitive: boolean;
  dmPolicy: DmPolicy;
  band: AgeBand | null;
}

export function parseSafetyPrefs(data: unknown): SafetyPrefs | null {
  let v: unknown = Array.isArray(data) ? data[0] : data;
  if (typeof v === 'string') {
    try {
      v = JSON.parse(v) as unknown;
    } catch {
      return null;
    }
  }
  if (typeof v !== 'object' || v === null) return null;
  const row = v as Record<string, unknown>;
  if (typeof row.filter_language !== 'boolean') return null;
  const band = row.age_band === 'adult' || row.age_band === 'teen' ? row.age_band : null;
  return {
    filterLanguage: row.filter_language,
    showSensitive: row.show_sensitive === true,
    dmPolicy: row.dm_policy === 'friends' || row.dm_policy === 'everyone' ? row.dm_policy : band === 'adult' ? 'everyone' : 'friends',
    band,
  };
}

export interface Safety extends SafetyPrefs {
  /** Sensitive content can't be turned on: a teen, or we don't know the age yet. */
  sensitiveLocked: boolean;
}

/** The preferences in force: the safe defaults until the saved ones are known. */
export function effectiveSafety(saved: SafetyPrefs | null, accountBand: AgeBand | null): Safety {
  const band = saved?.band ?? accountBand;
  const sensitiveLocked = band !== 'adult';
  return {
    band,
    sensitiveLocked,
    filterLanguage: saved?.filterLanguage ?? true,
    showSensitive: !sensitiveLocked && saved?.showSensitive === true,
    dmPolicy: saved?.dmPolicy ?? (band === 'adult' ? 'everyone' : 'friends'),
  };
}

/** shown; covered (tap to view); locked (stays covered). */
export type Cover = 'shown' | 'covered' | 'locked';

export function sensitiveCover(s: { isSensitive: boolean; own: boolean; showSensitive: boolean; locked: boolean; revealed: boolean }): Cover {
  if (!s.isSensitive || s.own) return 'shown';
  if (s.locked) return 'locked';
  return s.showSensitive || s.revealed ? 'shown' : 'covered';
}

// ── Store ───────────────────────────────────────────────────────────────────
interface Snapshot {
  userId: string | null;
  saved: SafetyPrefs | null;
  safety: Safety;
  mask: (text: string) => string;
  /** Sensitive items the player tapped to view, until they sign out. */
  revealed: ReadonlySet<string>;
}

const defaultMask = createMasker(BUNDLED_WORDS);
const initial = (userId: string | null, mask = defaultMask): Snapshot => ({
  userId,
  saved: null,
  safety: effectiveSafety(null, null),
  mask,
  revealed: new Set(),
});

let accountBand: AgeBand | null = null;
let snapshot: Snapshot = initial(null);
const listeners = new Set<() => void>();

function publish(next: Partial<Snapshot>) {
  const merged = { ...snapshot, ...next };
  snapshot = { ...merged, safety: effectiveSafety(merged.saved, accountBand) };
  listeners.forEach((l) => l());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export const getSafetySnapshot = () => snapshot;

/** Whose preferences these are. Another account starts from the defaults. */
export function setSafetyAccount(userId: string | null, band: AgeBand | null): void {
  accountBand = band;
  publish(userId === snapshot.userId ? {} : initial(userId, snapshot.mask));
}

/** Ignored when the account changed while the answer was on its way. */
export function setSavedSafety(userId: string, saved: SafetyPrefs | null): void {
  if (userId === snapshot.userId) publish({ saved });
}

/** The server's word list, always on top of the bundled one (so neither list can weaken the other). */
export function setFilterWords(words: readonly string[]): void {
  publish({ mask: words.length ? createMasker([...new Set([...BUNDLED_WORDS, ...words])]) : defaultMask });
}

export function revealSensitive(id: string): void {
  if (!snapshot.revealed.has(id)) publish({ revealed: new Set([...snapshot.revealed, id]) });
}

// ── Hooks ───────────────────────────────────────────────────────────────────
function useSnapshot(): Snapshot {
  return useSyncExternalStore(subscribe, getSafetySnapshot, getSafetySnapshot);
}

export function useSafety(): Safety & { loaded: boolean } {
  const { safety, saved } = useSnapshot();
  return { ...safety, loaded: saved !== null };
}

/** For text written by players: masked when "Filter bad language" is on, otherwise as typed. */
export function useFilteredText(): (text: string | null | undefined) => string {
  const { safety, mask } = useSnapshot();
  const on = safety.filterLanguage;
  return useCallback((text) => (!text ? '' : on ? mask(text) : text), [on, mask]);
}

/** A player's name for lists: the neutral "Player" when unreadable, filtered otherwise. */
export function usePlayerName(): (profile: { username?: string | null; display_name?: string | null } | null | undefined) => string {
  const T = useT();
  const clean = useFilteredText();
  return useCallback((profile) => clean(playerName(profile, T)), [clean, T]);
}

export function useSensitive(id: string, isSensitive: boolean | undefined, own: boolean): { cover: Cover; reveal: () => void } {
  const { safety, revealed } = useSnapshot();
  const cover = sensitiveCover({
    isSensitive: isSensitive === true,
    own,
    showSensitive: safety.showSensitive,
    locked: safety.sensitiveLocked,
    revealed: revealed.has(id),
  });
  const reveal = useCallback(() => revealSensitive(id), [id]);
  return { cover, reveal };
}
