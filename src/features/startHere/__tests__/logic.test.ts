import { computeStartHere, doneFlags, emptyClipsCta, emptyDuoCopy, EMPTY_LOCAL, startHereA11y, type StartHereSignals } from '../logic';
import { parseLocal } from '../progress';

jest.mock('../../../lib/supabase', () => ({ supabase: {} }));

const NONE: StartHereSignals = { friends: 0, partyMembers: 0, clips: 0, lobbyJoins: 0 };

describe('computeStartHere', () => {
  it('shows three actions named after the main game for a brand-new player', () => {
    const s = computeStartHere({ signals: NONE, mainGameName: 'VALORANT' });
    expect(s.visible).toBe(true);
    expect(s.doneCount).toBe(0);
    expect(s.actions.map((a) => a.id)).toEqual(['duo', 'join', 'clip']);
    expect(s.actions[0].title).toBe('Find a duo for VALORANT');
    expect(s.actions[0].route).toBe('/play?section=duo');
    expect(s.actions[1].title).toBe('Join an open scrim or lobby');
    expect(s.actions[1].route).toBe('/lfg');
    expect(s.actions[2].title).toBe('Post your first VALORANT clip');
    expect(s.actions[2].route).toBe('/clips/new');
  });

  it('falls back to generic copy without a main game', () => {
    const s = computeStartHere({ signals: NONE, mainGameName: null });
    expect(s.actions[0].title).toBe('Find a duo');
    expect(s.actions[2].title).toBe('Post your first clip');
  });

  it('stays visible with one action done and hides at two', () => {
    expect(computeStartHere({ signals: { ...NONE, clips: 1 }, mainGameName: null })).toMatchObject({ visible: true, doneCount: 1 });
    const two = computeStartHere({ signals: { ...NONE, clips: 1, friends: 2 }, mainGameName: null });
    expect(two.doneCount).toBe(2);
    expect(two.visible).toBe(false);
    expect(computeStartHere({ signals: { friends: 1, partyMembers: 3, clips: 4, lobbyJoins: 1 }, mainGameName: null }).visible).toBe(false);
  });

  it('derives each action from existing data or device-local progress', () => {
    expect(doneFlags(NONE, EMPTY_LOCAL)).toEqual({ duo: false, join: false, clip: false });
    expect(doneFlags({ ...NONE, friends: 1 }, EMPTY_LOCAL).duo).toBe(true);
    expect(doneFlags({ ...NONE, partyMembers: 1 }, EMPTY_LOCAL).duo).toBe(false); // solo party
    expect(doneFlags({ ...NONE, partyMembers: 2 }, EMPTY_LOCAL).duo).toBe(true);
    expect(doneFlags(NONE, { ...EMPTY_LOCAL, duoQueued: true }).duo).toBe(true);
    expect(doneFlags({ ...NONE, lobbyJoins: 1 }, EMPTY_LOCAL).join).toBe(true);
    expect(doneFlags(NONE, { ...EMPTY_LOCAL, scrimJoined: true }).join).toBe(true);
    expect(doneFlags({ ...NONE, clips: 1 }, EMPTY_LOCAL).clip).toBe(true);
  });

  it('can be dismissed', () => {
    expect(computeStartHere({ signals: NONE, local: { ...EMPTY_LOCAL, dismissed: true }, mainGameName: null }).visible).toBe(false);
  });

  it('describes progress for screen readers', () => {
    const s = computeStartHere({ signals: { ...NONE, clips: 1 }, mainGameName: null });
    expect(startHereA11y(s)).toBe('Start here. 1 of 3 done.');
  });
});

describe('empty-state copy', () => {
  it('names the game in the clips call to action', () => {
    expect(emptyClipsCta('BGMI').cta).toBe('Post the first clip for BGMI');
    expect(emptyClipsCta(null).cta).toBe('Post the first clip');
    expect(emptyClipsCta('  ').cta).toBe('Post the first clip');
  });
  it('invites the player to be first in the duo queue', () => {
    const c = emptyDuoCopy('VALORANT');
    expect(c.title).toBe('Be the first in the queue');
    expect(c.message).toContain("we'll notify you when someone joins");
    expect(c.message).toContain('VALORANT');
    expect(emptyDuoCopy(undefined).message).not.toContain('undefined');
  });
});

describe('parseLocal', () => {
  it('reads stored progress and survives junk', () => {
    expect(parseLocal(JSON.stringify({ duoQueued: true }))).toEqual({ duoQueued: true, scrimJoined: false, dismissed: false });
    expect(parseLocal('not json')).toEqual(EMPTY_LOCAL);
    expect(parseLocal(null)).toEqual(EMPTY_LOCAL);
  });
});
