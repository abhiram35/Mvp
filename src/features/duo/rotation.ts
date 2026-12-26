// Which player the duo finder reveals next. Pure logic (no React, no storage), so it is unit-tested.
//
// "Seen" is the list of player ids already revealed to me for one game, oldest first. A scan
// shows a player I haven't seen whenever there is one; only once I've seen everyone who matches
// does a player come back, starting with the one shown longest ago.

/** How many seen ids are kept per game (oldest dropped first). */
export const SEEN_CAP = 300;

/**
 * Orders matches for the reveal: players not seen yet first (in the server's best-match order),
 * then players already seen, least recently shown first, so the one just shown comes last.
 */
export function rotateMatches<T extends { profile: { id: string } }>(matches: readonly T[], seen: readonly string[]): T[] {
  const when = new Map<string, number>();
  seen.forEach((id, i) => when.set(id, i));
  const fresh: T[] = [];
  const repeat: T[] = [];
  for (const m of matches) (when.has(m.profile.id) ? repeat : fresh).push(m);
  repeat.sort((a, b) => (when.get(a.profile.id) ?? 0) - (when.get(b.profile.id) ?? 0));
  return [...fresh, ...repeat];
}

/** Records that `id` was just shown: it moves to the end (most recent); the list is capped. */
export function markSeen(seen: readonly string[], id: string, cap = SEEN_CAP): string[] {
  const next = seen.filter((x) => x !== id);
  next.push(id);
  return next.length > cap ? next.slice(next.length - cap) : next;
}

/** Parses a stored seen list; anything unexpected becomes an empty list. */
export function parseSeen(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const v: unknown = JSON.parse(raw);
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x.length > 0) : [];
  } catch {
    return [];
  }
}
