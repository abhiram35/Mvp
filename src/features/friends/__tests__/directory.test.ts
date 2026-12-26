import { gamesLine, mergePlayers, normalisePlayers, relationOf, type DirectoryPlayer } from '../directory';

const profile = (id: string, username = `user_${id}`) => ({ id, username, display_name: username.toUpperCase(), languages: ['English'] });
const row = (id: string, extra: Record<string, unknown> = {}) => ({ profile: profile(id), friendship: null, games: [], shared_games: 0, ...extra });

describe('normalisePlayers', () => {
  it('reads plain rows', () => {
    const [p] = normalisePlayers([row('a', { games: ['valorant', 'cs2'], shared_games: 2 })]);
    expect(p).toMatchObject({ profile: { id: 'a', username: 'user_a' }, friendship: null, games: ['valorant', 'cs2'], shared_games: 2 });
  });

  it('unwraps single-column rows and JSON strings', () => {
    const out = normalisePlayers([{ list_players: row('a') }, JSON.stringify(row('b'))]);
    expect(out.map((p) => p.profile.id)).toEqual(['a', 'b']);
  });

  it('keeps a pending request', () => {
    const [p] = normalisePlayers([row('a', { friendship: { id: 'f1', status: 'pending', requester_id: 'me' } })]);
    expect(p?.friendship).toEqual({ id: 'f1', status: 'pending', requester_id: 'me' });
  });

  it('drops rows without a readable profile and cleans odd fields', () => {
    const out = normalisePlayers([
      null,
      { profile: { id: 'x' } },
      { profile: null },
      { profile: { ...profile('b'), languages: null }, games: ['valorant', 3], shared_games: 'lots', friendship: { id: 1 } },
    ]);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ games: ['valorant'], shared_games: 0, friendship: null, profile: { languages: [] } });
  });

  it('treats null or a single object sensibly', () => {
    expect(normalisePlayers(null)).toEqual([]);
    expect(normalisePlayers(row('a'))).toHaveLength(1);
  });
});

describe('mergePlayers', () => {
  it('appends a page without repeating players', () => {
    const [a, b, c] = normalisePlayers([row('a'), row('b'), row('c')]) as [DirectoryPlayer, DirectoryPlayer, DirectoryPlayer];
    expect(mergePlayers([a, b], [b, c]).map((p) => p.profile.id)).toEqual(['a', 'b', 'c']);
  });
});

describe('relationOf', () => {
  it('maps a friendship to what the button shows', () => {
    expect(relationOf(null, 'me')).toBe('none');
    expect(relationOf(undefined, 'me')).toBe('none');
    expect(relationOf({ status: 'pending', requester_id: 'me' }, 'me')).toBe('sent');
    expect(relationOf({ status: 'pending', requester_id: 'them' }, 'me')).toBe('incoming');
    expect(relationOf({ status: 'accepted', requester_id: 'them' }, 'me')).toBe('friends');
  });
});

describe('gamesLine', () => {
  const names: Record<string, string> = { valorant: 'VALORANT', cs2: 'Counter-Strike 2', bgmi: 'BGMI' };
  const nameOf = (id: string) => names[id];

  it('names the games in common first', () => {
    expect(gamesLine({ games: ['valorant', 'cs2', 'bgmi'], shared_games: 2 }, nameOf)).toBe('2 games in common: VALORANT, Counter-Strike 2');
    expect(gamesLine({ games: ['cs2', 'bgmi'], shared_games: 1 }, nameOf)).toBe('1 game in common: Counter-Strike 2');
  });

  it('lists what they play when nothing is shared', () => {
    expect(gamesLine({ games: ['bgmi'], shared_games: 0 }, nameOf)).toBe('Plays BGMI');
  });

  it('skips unknown games and stays empty with none', () => {
    expect(gamesLine({ games: ['mystery', 'bgmi'], shared_games: 0 }, nameOf)).toBe('Plays BGMI');
    expect(gamesLine({ games: [], shared_games: 0 }, nameOf)).toBe('');
    expect(gamesLine({ games: ['mystery'], shared_games: 1 }, nameOf)).toBe('1 game in common');
  });
});
