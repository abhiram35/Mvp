// "Start here" card for new players: three first actions, derived from data the app already has.
// Pure (no React / Supabase), tested in __tests__/logic.test.ts.
import type { IconName } from '../../components/ui';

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
  title: string;
  hint: string;
  icon: IconName;
  done: boolean;
  route: '/squad' | '/lfg' | '/clips/new';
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
      icon: 'people-outline',
      done: done.duo,
      route: '/squad',
    },
    {
      id: 'join',
      title: 'Join an open scrim or lobby',
      hint: 'Hop into a group that is looking for players right now.',
      icon: 'flash-outline',
      done: done.join,
      route: '/lfg',
    },
    {
      id: 'clip',
      title: game ? `Post your first ${game} clip` : 'Post your first clip',
      hint: 'Paste a YouTube, Twitch or Medal link to your best play.',
      icon: 'film-outline',
      done: done.clip,
      route: '/clips/new',
    },
  ];
  const doneCount = actions.filter((a) => a.done).length;
  return { visible: !local.dismissed && doneCount < DONE_TO_HIDE, doneCount, actions };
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
