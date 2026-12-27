// Pure logic for the Duo "matchmaking lobby": the queue state machine, the play-style
// slider stops, match reasons and small colour helpers. No React here, so it is unit-tested.

import { PLAY_TIME_LABELS, REGION_LABELS, type PlayStyle, type PlayTime, type Region, type SquadmateMatch } from '../../lib/types';

// ── Queue state machine ─────────────────────────────────────────────────────
export type QueuePhase = 'idle' | 'searching' | 'found' | 'empty' | 'error';

export interface QueueState {
  phase: QueuePhase;
  /** Bumped on every reveal so the player card re-animates. */
  revealKey: number;
  error: string | null;
}

export type QueueAction =
  | { type: 'queue' }
  | { type: 'results'; count: number }
  | { type: 'error'; message: string }
  | { type: 'cancel' }
  | { type: 'back' };

export const initialQueue: QueueState = { phase: 'idle', revealKey: 0, error: null };

export function queueReducer(state: QueueState, action: QueueAction): QueueState {
  switch (action.type) {
    case 'queue':
      // Also from the reveal: "Scan again" searches afresh for someone new.
      return { ...state, phase: 'searching', error: null };
    case 'results':
      // A late result after Cancel / Back is ignored.
      if (state.phase !== 'searching') return state;
      return action.count > 0
        ? { ...state, phase: 'found', revealKey: state.revealKey + 1 }
        : { ...state, phase: 'empty' };
    case 'error':
      if (state.phase !== 'searching') return state;
      return { ...state, phase: 'error', error: action.message };
    case 'cancel':
    case 'back':
      return { ...state, phase: 'idle', error: null };
  }
}

// ── Play-style slider ───────────────────────────────────────────────────────
/** Three stops on the Chill ↔ Sweaty bar. The middle stop means "any style" (no filter). */
export const STYLE_STOPS: readonly { value: PlayStyle | null; label: string; a11y: string }[] = [
  { value: 'casual', label: 'Chill', a11y: 'Chill (casual)' },
  { value: null, label: 'Any style', a11y: 'Any play style' },
  { value: 'competitive', label: 'Sweaty', a11y: 'Sweaty (competitive)' },
];

export function styleStopIndex(style: PlayStyle | null): number {
  const i = STYLE_STOPS.findIndex((s) => s.value === style);
  return i < 0 ? 1 : i;
}

// ── Timer ───────────────────────────────────────────────────────────────────
/** 7 → "00:07", 75 → "01:15" (caps at 99:59). */
export function formatQueueTime(seconds: number): string {
  const s = Math.max(0, Math.min(99 * 60 + 59, Math.floor(seconds)));
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(Math.floor(s / 60))}:${pad(s % 60)}`;
}

// ── Match reasons ───────────────────────────────────────────────────────────
export interface ReasonContext {
  gameName: string;
  myRegion?: Region | null;
  /** My own duo preferences (they aren't shown on profiles; they explain matches here). */
  me?: { play_style?: PlayStyle | null; has_mic?: boolean | null; play_times?: readonly PlayTime[] | null } | null;
}

const TIME_WORDS: Record<PlayTime, string> = { morning: 'mornings', afternoon: 'afternoons', evening: 'evenings', late_night: 'late nights' };

/** "Both play evenings" / "Both play mornings & evenings" from the overlap, in day order. */
export function sharedPlayTimes(a: readonly PlayTime[] | null | undefined, b: readonly PlayTime[] | null | undefined): PlayTime[] {
  const mine = new Set(a ?? []);
  return (Object.keys(PLAY_TIME_LABELS) as PlayTime[]).filter((t) => mine.has(t) && (b ?? []).includes(t));
}

/**
 * Up to four short, true reasons why this player was matched (shown under the match ring).
 * These are the same signals find_squadmates scores on: languages, mic, play times, style,
 * region, then rank and reputation.
 */
export function matchReasons(match: SquadmateMatch, ctx: ReasonContext): string[] {
  const out: string[] = [`Both play ${ctx.gameName}`];
  const p = match.profile;
  const me = ctx.me ?? null;
  if (match.shared_languages.length > 0) out.push(`Speaks ${match.shared_languages.slice(0, 2).join(' & ')}`);
  if (p.has_mic && me?.has_mic) out.push('Both on mic');
  const times = sharedPlayTimes(me?.play_times, p.play_times);
  if (times.length > 0) out.push(`Both play ${times.slice(0, 2).map((t) => TIME_WORDS[t]).join(' & ')}`);
  if (me?.play_style && p.play_style && me.play_style !== 'both' && p.play_style === me.play_style) {
    out.push(me.play_style === 'competitive' ? 'Both play to win' : 'Both here for fun');
  }
  if (ctx.myRegion && p.region === ctx.myRegion) out.push(`Same region: ${REGION_LABELS[p.region] ?? p.region}`);
  const rank = [match.game.rank, match.game.role].filter(Boolean).join(' · ');
  if (rank) out.push(rank);
  if (p.has_mic && !me?.has_mic) out.push('Has a mic');
  if (match.reputation && match.reputation.level > 1) out.push(`Rep level ${match.reputation.level}`);
  return out.slice(0, 4);
}

// ── Colour helpers ──────────────────────────────────────────────────────────
/**
 * `#RGB` / `#RRGGBB` → `rgba(r,g,b,a)`. Anything else (already rgba, named colours) is returned
 * unchanged, so callers should not rely on the alpha for non-hex input.
 */
export function withAlpha(color: string, alpha: number): string {
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(color.trim());
  if (!m) return color;
  let hex = m[1];
  if (hex.length === 3) hex = hex.split('').map((c) => c + c).join('');
  const n = parseInt(hex, 16);
  const a = Math.max(0, Math.min(1, alpha));
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}
