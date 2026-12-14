// "Start here" card for new players: three first actions, derived from data the app already has.
// Pure (no React / Supabase), tested in __tests__/logic.test.ts.
import type { IconName } from '../../components/ui';
import type { TFunction } from '../../lib/i18n/core';
import { playHref } from '../lobby/playRoutes';

export type StartHereActionId = 'duo' | 'join' | 'clip';

/** What we know about the player's activity. All counts come from existing tables. */
export interface StartHereSignals {
  /** Accepted friends. */
  friends: number;
  /** Players in my party, me included (0 or 1 = solo). */
  partyMembers: number;
  /** My clips that are not removed. */
  clips: number;
  /** Lobby requests I sent + lobbies I opened. */
  lobbyJoins: number;
}

/** Device-local progress that has no table of its own (a search or a scrim request leaves no row I can read). */
export interface StartHereLocal {
  duoQueued: boolean;
  scrimJoined: boolean;
  dismissed: boolean;
}

export const EMPTY_LOCAL: StartHereLocal = { duoQueued: false, scrimJoined: false, dismissed: false };

/** The card disappears once this many of the three actions are done. */
export const DONE_TO_HIDE = 2;

export interface StartHereAction {
  id: StartHereActionId;
  /** English copy (also what tests and logs see). The card shows `startHereCopy` in the player's language. */
  title: string;
  hint: string;
  /** The player's main game name, when known (fills {game} in translated copy). */
  game: string | null;
  icon: IconName;
  done: boolean;
  route: ReturnType<typeof playHref> | '/lfg' | '/clips/new';
}

export interface StartHereState {
  visible: boolean;
  doneCount: number;
  actions: StartHereAction[];
}

export function doneFlags(signals: StartHereSignals, local: StartHereLocal): Record<StartHereActionId, boolean> {
  return {
    duo: signals.friends > 0 || signals.partyMembers > 1 || local.duoQueued,
    join: signals.lobbyJoins > 0 || local.scrimJoined,
    clip: signals.clips > 0,
  };
}

export function computeStartHere(input: {
  signals: StartHereSignals;
  local?: StartHereLocal;
  /** Name of the player's main game from onboarding (null: not known yet). */
  mainGameName: string | null;
}): StartHereState {
  const local = input.local ?? EMPTY_LOCAL;
  const done = doneFlags(input.signals, local);
  const game = input.mainGameName?.trim() || null;
  const actions: StartHereAction[] = [
    {
      id: 'duo',
      title: game ? `Find a duo for ${game}` : 'Find a duo',
      hint: 'Get matched with a teammate who plays like you.',
      game,
      icon: 'people-outline',
      done: done.duo,
      route: playHref('duo'),
    },
    {
      id: 'join',
      title: 'Join an open scrim or lobby',
      hint: 'Hop into a group that is looking for players right now.',
      game,
      icon: 'flash-outline',
      done: done.join,
      route: '/lfg',
    },
    {
      id: 'clip',
      title: game ? `Post your first ${game} clip` : 'Post your first clip',
      hint: 'Paste a YouTube, Twitch or Medal link to your best play.',
      game,
      icon: 'film-outline',
      done: done.clip,
      route: '/clips/new',
    },
  ];
  const doneCount = actions.filter((a) => a.done).length;
  return { visible: !local.dismissed && doneCount < DONE_TO_HIDE, doneCount, actions };
}

/** Title and hint for an action in the player's language. */
export function startHereCopy(t: TFunction, action: Pick<StartHereAction, 'id' | 'game'>): { title: string; hint: string } {
  const game = action.game;
  switch (action.id) {
    case 'duo':
      return { title: game ? t('startHere.duoGame', { game }) : t('startHere.duo'), hint: t('startHere.duoHint') };
    case 'join':
      return { title: t('startHere.join'), hint: t('startHere.joinHint') };
    case 'clip':
      return { title: game ? t('startHere.clipGame', { game }) : t('startHere.clip'), hint: t('startHere.clipHint') };
  }
}

/** Screen-reader summary: "Start here. 1 of 3 done." */
export function startHereA11y(state: Pick<StartHereState, 'doneCount' | 'actions'>): string {
  return `Start here. ${state.doneCount} of ${state.actions.length} done.`;
}

// ── Friendly empty-state copy ───────────────────────────────────────────────
const forGame = (game: string | null | undefined) => (game?.trim() ? ` for ${game.trim()}` : '');

/** Empty clips feed: a friendly line and a primary action that names the player's game. */
export function emptyClipsCta(game: string | null | undefined): { cta: string; line: string } {
  const g = game?.trim();
  return {
    cta: g ? `Post the first clip for ${g}` : 'Post the first clip',
    line: g ? `Nobody has shared a ${g} clip yet. Yours could be the first.` : 'Nobody has shared a clip yet. Yours could be the first.',
  };
}

/** Empty duo queue: nobody matches yet. The action is a lobby, so "we'll notify you" is true. */
export function emptyDuoCopy(game: string | null | undefined): { title: string; message: string; cta: string } {
  return {
    title: 'Be the first in the queue',
    message: `Nobody${forGame(game)} matches that loadout yet. Post a lobby and we'll notify you when someone joins.`,
    cta: 'Post a lobby',
  };
}
