// Trust signals shown up front on player cards: rank, region, languages and the
// "good teammate" score. Pure (no React), tested in __tests__/trust.test.ts.
import { REGION_LABELS, type PlayerStats, type Region, type ReputationSummary } from '../../lib/types';

/** Ratings needed before a percentage is shown (same rule as the profile's reputation line). */
export const MIN_RATINGS_FOR_TRUST = 3;
/** Positive share at or above this reads as a "good teammate". */
export const GOOD_TEAMMATE_PCT = 80;
const MAX_LANGUAGES = 2;

export interface TrustInput {
  /** The player's rank in the game shown (or the rank a lobby asks for). */
  rank?: string | null;
  region?: Region | null;
  languages?: readonly string[] | null;
  /** Compact reputation from squad finder rows. */
  reputation?: ReputationSummary | null;
  /** Full stats (profile header, lobby author). Wins over `reputation` when both are given. */
  stats?: Pick<PlayerStats, 'level' | 'ratings_received' | 'positive_ratings'> | null;
}

export type TrustTone = 'good' | 'neutral' | 'new';

export interface TrustSummary {
  rank: string | null;
  region: string | null;
  /** First two languages. */
  languages: string[];
  moreLanguages: number;
  /** "92% good teammate", "Rated by 5 teammates" or "New player". */
  score: string;
  tone: TrustTone;
  level: number | null;
  /** One sentence for screen readers. */
  a11y: string;
}

function scoreOf(input: TrustInput): { score: string; tone: TrustTone; level: number | null } {
  const src = input.stats ?? input.reputation ?? null;
  if (!src) return { score: 'New player', tone: 'new', level: null };
  const received = Math.max(0, src.ratings_received);
  const positive = (src as { positive_ratings?: number }).positive_ratings;
  if (received >= MIN_RATINGS_FOR_TRUST) {
    if (typeof positive === 'number') {
      const pct = Math.max(0, Math.min(100, Math.round((positive / received) * 100)));
      return { score: `${pct}% good teammate`, tone: pct >= GOOD_TEAMMATE_PCT ? 'good' : 'neutral', level: src.level };
    }
    return { score: `Rated by ${received} teammates`, tone: 'neutral', level: src.level };
  }
  return { score: 'New player', tone: 'new', level: src.level };
}

export function trustSummary(input: TrustInput): TrustSummary {
  const rank = input.rank?.trim() || null;
  const region = input.region ? (REGION_LABELS[input.region] ?? input.region) : null;
  const all = (input.languages ?? []).filter((l) => !!l);
  const languages = all.slice(0, MAX_LANGUAGES);
  const moreLanguages = Math.max(0, all.length - languages.length);
  const { score, tone, level } = scoreOf(input);
  const bits = [
    score,
    level != null ? `level ${level}` : null,
    rank ? `rank ${rank}` : null,
    region,
    all.length ? `speaks ${all.join(', ')}` : null,
  ].filter(Boolean);
  return { rank, region, languages, moreLanguages, score, tone, level, a11y: bits.join(', ') };
}

/**
 * "VALORANT · Diamond 2" for a profile header: the game they're playing now if it has a rank,
 * else the first ranked game. null when no game has a rank.
 */
export function mainRankLabel(
  games: readonly { game_id: string; rank: string | null; play_status?: string | null }[],
  nameOf: (gameId: string) => string | undefined,
): string | null {
  const ranked = games.filter((g) => !!g.rank?.trim());
  const pick = ranked.find((g) => g.play_status === 'playing') ?? ranked[0];
  if (!pick) return null;
  const name = nameOf(pick.game_id);
  return name ? `${name} · ${pick.rank!.trim()}` : pick.rank!.trim();
}
