// Optimistic GG state shared by the feed and the thread (see shared.ts for helpers).
import { useSyncExternalStore } from 'react';
import { supabase } from '../../lib/supabase';
import type { UUID } from '../../lib/types';
import { normaliseGgResult } from './shared';

// ── GG state (shared, optimistic) ───────────────────────────────────────────
// Optimistic GG values live in a tiny store so the feed and the thread agree while a
// toggle is in flight. Settled values are dropped once fresh server data arrives.

export type GgTarget = 'post' | 'reply';
export interface GgState {
  has_gg: boolean;
  gg_count: number;
}
interface GgEntry {
  value: GgState;
  pending: boolean;
}

const ggEntries = new Map<string, GgEntry>();
const ggListeners = new Set<() => void>();
const ggKey = (kind: GgTarget, id: string) => `${kind}:${id}`;

function emitGg() {
  ggListeners.forEach((l) => l());
}

function subscribeGg(listener: () => void) {
  ggListeners.add(listener);
  return () => {
    ggListeners.delete(listener);
  };
}

/** Forget settled optimistic values for rows that were just re-fetched from the server. */
export function clearSettledGg(kind: GgTarget, ids: string[]) {
  let changed = false;
  for (const id of ids) {
    const key = ggKey(kind, id);
    const entry = ggEntries.get(key);
    if (entry && !entry.pending) {
      ggEntries.delete(key);
      changed = true;
    }
  }
  if (changed) emitGg();
}

/** The GG state to show: the optimistic / just-toggled value if any, else the server row. */
export function useGgState(kind: GgTarget, id: string, base: GgState): GgState & { pending: boolean } {
  const key = ggKey(kind, id);
  const entry = useSyncExternalStore(
    subscribeGg,
    () => ggEntries.get(key),
    () => ggEntries.get(key),
  );
  return entry ? { ...entry.value, pending: entry.pending } : { ...base, pending: false };
}

/**
 * Gives or takes back the caller's GG. Updates the UI immediately and rolls back if the
 * server refuses. `current` is what the UI shows right now. Throws on failure.
 */
export async function toggleGg(kind: GgTarget, id: UUID, current: GgState): Promise<GgState> {
  const key = ggKey(kind, id);
  const previous = ggEntries.get(key);
  if (previous?.pending) return previous.value; // ignore double taps
  const optimistic: GgState = {
    has_gg: !current.has_gg,
    gg_count: Math.max(0, current.gg_count + (current.has_gg ? -1 : 1)),
  };
  ggEntries.set(key, { value: optimistic, pending: true });
  emitGg();
  try {
    const { data, error } =
      kind === 'post'
        ? await supabase.rpc('toggle_post_gg', { p_post_id: id })
        : await supabase.rpc('toggle_reply_gg', { p_reply_id: id });
    if (error) throw error;
    const result = normaliseGgResult(data) ?? optimistic;
    ggEntries.set(key, { value: result, pending: false });
    emitGg();
    return result;
  } catch (e) {
    if (previous) ggEntries.set(key, previous);
    else ggEntries.delete(key);
    emitGg();
    throw e;
  }
}

