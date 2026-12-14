import { translatorFor } from '../../../lib/i18n';
import { computeStartHere, startHereCopy, EMPTY_LOCAL } from '../logic';

jest.mock('../../../lib/supabase', () => ({ supabase: {} }));

const NONE = { friends: 0, partyMembers: 0, clips: 0, lobbyJoins: 0 };

describe('startHereCopy', () => {
  const state = computeStartHere({ signals: NONE, local: EMPTY_LOCAL, mainGameName: 'VALORANT' });
  const noGame = computeStartHere({ signals: NONE, local: EMPTY_LOCAL, mainGameName: null });

  it('reproduces the English copy of the pure logic', () => {
    const en = translatorFor('en');
    for (const a of [...state.actions, ...noGame.actions]) {
      expect(startHereCopy(en, a)).toEqual({ title: a.title, hint: a.hint });
    }
  });

  it('translates to Hindi and keeps the game name and game terms', () => {
    const hi = translatorFor('hi');
    expect(startHereCopy(hi, state.actions[0]!).title).toBe('VALORANT के लिए Duo ढूँढें');
    expect(startHereCopy(hi, state.actions[2]!).title).toBe('अपनी पहली VALORANT Clip डालें');
    expect(startHereCopy(hi, noGame.actions[2]!).title).toBe('अपनी पहली Clip डालें');
    expect(startHereCopy(hi, state.actions[1]!).title).toContain('Scrim');
  });

  it('points the duo action at the Play hub', () => {
    expect(state.actions[0]!.route).toBe('/play?section=duo');
  });
});
