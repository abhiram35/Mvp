// Pure helpers for the Lobby tab: the live ticker, mode tile subtitles, the player bar line and
// the reputation ring. Tested in __tests__/logic.test.ts.
import type { TFunction } from '../../lib/i18n/core';
import type { PlayerStats } from '../../lib/types';
import { startsIn } from '../scrims/logic';
import type { Scrim } from '../scrims/types';
import type { Tournament, TournamentMatch } from '../tournaments/types';

const HOUR = 3600_000;
/** A booked scrim reads as "live" for this long after its start time. */
export const SCRIM_LIVE_WINDOW_MS = 3 * HOUR;
/** Upcoming scrims enter the ticker this long before they start. */
export const SCRIM_SOON_WINDOW_MS = 24 * HOUR;
/** Ratings needed before "N% reliable" is shown (same rule as the player card). */
export const MIN_RATINGS_FOR_RELIABLE = 3;

export type TickerRoute =
  | { pathname: '/tournaments/[id]'; params: { id: string } }
  | { pathname: '/tournaments/match/[id]'; params: { id: string } }
  | { pathname: '/scrims/[id]'; params: { id: string } };

export interface TickerItem {
  key: string;
  /** 'live' items get the live dot; 'soon' ones a clock. */
  tone: 'live' | 'soon';
  text: string;
  route: TickerRoute;
  /** Sort key: live first, then by start time. */
  at: number;
}

export interface TickerInput {
  liveTournaments: Pick<Tournament, 'id' | 'name' | 'game_id' | 'status' | 'starts_at'>[];
  myScrims: Pick<Scrim, 'id' | 'status' | 'scheduled_at' | 'host_team_id' | 'host' | 'opponent'>[];
  readyMatches: (Pick<TournamentMatch, 'id' | 'status' | 'tournament_id' | 'round'> & { tournament_name?: string | null })[];
  /** My team ids, to name the opponent in "vs <TAG>". */
  myTeamIds: readonly string[];
  gameName: (id: string) => string | undefined;
}

function teamLabel(team: { tag?: string | null; name?: string | null } | null | undefined): string {
  return (team?.tag || team?.name || 'TBD').toString();
}

/** Ticker entries, live first, then soonest first. Empty when nothing is happening. */
export function buildTicker(input: TickerInput, now: number): TickerItem[] {
  const items: TickerItem[] = [];
  for (const t of input.liveTournaments) {
    if (t.status !== 'live') continue;
    const game = input.gameName(t.game_id);
    items.push({
      key: `t:${t.id}`,
      tone: 'live',
      text: `${t.name}${game ? ` · ${game}` : ''}`,
      route: { pathname: '/tournaments/[id]', params: { id: t.id } },
      at: Date.parse(t.starts_at) || now,
    });
  }
  for (const m of input.readyMatches) {
    if (m.status !== 'ready') continue;
    items.push({
      key: `m:${m.id}`,
      tone: 'live',
      text: `Your match is ready${m.tournament_name ? ` · ${m.tournament_name}` : ''}`,
      route: { pathname: '/tournaments/match/[id]', params: { id: m.id } },
      at: now - 1, // matches I must play go before the other live items
    });
  }
  const mine = new Set(input.myTeamIds);
  for (const s of input.myScrims) {
    if (s.status !== 'booked') continue;
    const at = Date.parse(s.scheduled_at);
    if (!Number.isFinite(at)) continue;
    const diff = at - now;
    const live = diff <= 0 && -diff < SCRIM_LIVE_WINDOW_MS;
    const soon = diff > 0 && diff <= SCRIM_SOON_WINDOW_MS;
    if (!live && !soon) continue;
    const opponent = s.host_team_id && mine.has(s.host_team_id) ? s.opponent : s.host;
    items.push({
      key: `s:${s.id}`,
      tone: live ? 'live' : 'soon',
      text: live ? `Scrim vs ${teamLabel(opponent)} · live` : `Scrim vs ${teamLabel(opponent)} · ${startsIn(s.scheduled_at, now)}`,
      route: { pathname: '/scrims/[id]', params: { id: s.id } },
      at,
    });
  }
  return items.sort((a, b) => (a.tone === b.tone ? a.at - b.at : a.tone === 'live' ? -1 : 1));
}

/** Screen-reader summary of the ticker. */
export function tickerA11yLabel(items: readonly TickerItem[]): string {
  if (items.length === 0) return '';
  return `Live now: ${items.map((i) => i.text).join('; ')}`;
}

export interface ModeCounts {
  scrims: number | null;
  cups: number | null;
  lobbies: number | null;
}

/** Subtitles for the three mode tiles; static copy when a count isn't known. */
export function modeSubtitles(c: ModeCounts | null): { scrims: string; cups: string; lobbies: string } {
  const n = (v: number | null | undefined) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  const scrims = n(c?.scrims);
  const cups = n(c?.cups);
  const lobbies = n(c?.lobbies);
  return {
    scrims: scrims == null ? 'Team practice' : scrims === 0 ? 'Post the first' : `${scrims} open`,
    cups: cups == null ? 'Tournaments' : cups === 0 ? 'Upcoming cups' : `${cups} live`,
    lobbies: lobbies == null ? 'Join a group' : lobbies === 0 ? 'Host one' : `${lobbies} open`,
  };
}

/** Same as modeSubtitles, in the player's language (counts stay numbers; static copy comes from the dictionary). */
export function modeSubtitlesT(t: TFunction, c: ModeCounts | null): { scrims: string; cups: string; lobbies: string } {
  const n = (v: number | null | undefined) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  const scrims = n(c?.scrims);
  const cups = n(c?.cups);
  const lobbies = n(c?.lobbies);
  return {
    scrims: scrims == null ? t('compete.scrimsNone') : scrims === 0 ? t('compete.scrimsZero') : t('compete.scrimsCount', { n: scrims }),
    cups: cups == null ? t('compete.cupsNone') : cups === 0 ? t('compete.cupsZero') : t('compete.cupsCount', { n: cups }),
    lobbies: lobbies == null ? t('compete.lobbiesNone') : lobbies === 0 ? t('compete.lobbiesZero') : t('compete.lobbiesCount', { n: lobbies }),
  };
}

// ── Play hub (card hub) ─────────────────────────────────────────────────────
export interface HubTile {
  title: string;
  subtitle: string;
}

/**
 * Copy for the Lobby and Scrims tiles. A number is only shown when the count is a real number;
 * an unknown (null) count gets number-free copy, never a made-up one.
 */
export function hubTilesT(t: TFunction, c: ModeCounts | null): { lobby: HubTile; scrims: HubTile } {
  const n = (v: number | null | undefined) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null);
  const lobbies = n(c?.lobbies);
  const scrims = n(c?.scrims);
  return {
    lobby:
      lobbies == null
        ? { title: t('play.hub.lobbyNone'), subtitle: t('play.hub.lobbySub') }
        : lobbies === 0
          ? { title: t('play.hub.lobbyZero'), subtitle: t('play.hub.lobbyZeroSub') }
          : { title: lobbies === 1 ? t('play.hub.lobbyOne') : t('play.hub.lobbyMany', { n: lobbies }), subtitle: t('play.hub.lobbySub') },
    scrims:
      scrims == null
        ? { title: t('play.hub.scrimsNone'), subtitle: t('play.hub.scrimsSub') }
        : scrims === 0
          ? { title: t('play.hub.scrimsZero'), subtitle: t('play.hub.scrimsZeroSub') }
          : { title: scrims === 1 ? t('play.hub.scrimsOne') : t('play.hub.scrimsMany', { n: scrims }), subtitle: t('play.hub.scrimsSub') },
  };
}

/** The next cup players can still join: registration open and not started yet, soonest first. */
export function pickNextCup<T extends Pick<Tournament, 'status' | 'starts_at'>>(list: readonly T[], now: number): T | null {
  let best: T | null = null;
  let bestAt = Infinity;
  for (const c of list) {
    if (c.status !== 'registration') continue;
    const at = Date.parse(c.starts_at);
    if (!Number.isFinite(at) || at <= now || at >= bestAt) continue;
    best = c;
    bestAt = at;
  }
  return best;
}

const DAY_MS = 24 * HOUR;

/** "Today 7 PM", "Tomorrow 7:30 PM", "Saturday 7 PM", or "12 Dec, 7 PM" for later dates (device time zone). */
export function cupWhenT(t: TFunction, iso: string, now: number, locale: string): string {
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return '';
  const startOfDay = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diffDays = Math.round((startOfDay(d) - startOfDay(new Date(now))) / DAY_MS);
  const time = new Intl.DateTimeFormat(locale, { hour: 'numeric', ...(d.getMinutes() ? { minute: '2-digit' as const } : {}) }).format(d);
  if (diffDays <= 0) return `${t('play.hub.today')} ${time}`;
  if (diffDays === 1) return `${t('play.hub.tomorrow')} ${time}`;
  if (diffDays < 7) return `${new Intl.DateTimeFormat(locale, { weekday: 'long' }).format(d)} ${time}`;
  return `${new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short' }).format(d)}, ${time}`;
}

/** XP progress into the current level, 0..1. */
export function levelProgress(stats: Pick<PlayerStats, 'xp_into_level' | 'xp_for_next'> | null | undefined): number {
  if (!stats) return 0;
  const need = Math.max(1, stats.xp_for_next);
  return Math.max(0, Math.min(1, stats.xp_into_level / need));
}

/** "92% reliable" once enough teammates rated the player; else "Level 4" (or null while loading). */
export function reputationLine(stats: Pick<PlayerStats, 'level' | 'ratings_received' | 'positive_ratings'> | null | undefined): string | null {
  if (!stats) return null;
  if (stats.ratings_received >= MIN_RATINGS_FOR_RELIABLE) {
    const pct = Math.round((stats.positive_ratings / stats.ratings_received) * 100);
    return `${Math.max(0, Math.min(100, pct))}% reliable · Lv ${stats.level}`;
  }
  return `Level ${stats.level}`;
}

/** The player's main game: the first of their profile games that can be squadded, else the first. */
export function pickMainGame<G extends { id: string }>(profileGameIds: readonly string[], byId: (id: string) => G | undefined, squadable: (g: G) => boolean): G | undefined {
  const games = profileGameIds.map(byId).filter((g): g is G => !!g);
  return games.find(squadable) ?? games[0];
}

/**
 * Free slots shown in the invite sheet. `serverSlotsLeft` already counts every invite the
 * server knows about (`invitedIds`); invites sent from the sheet only count locally until the
 * party reload shows them, so nothing is counted twice.
 */
export function sheetSlotsLeft(serverSlotsLeft: number, sentIds: Iterable<string>, invitedIds: ReadonlySet<string>): number {
  let pending = 0;
  for (const id of sentIds) if (!invitedIds.has(id)) pending += 1;
  return Math.max(0, serverSlotsLeft - pending);
}
