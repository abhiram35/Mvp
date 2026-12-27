import { parseMyPlayNow, parsePlayNowList, timeLeftLabel } from '../logic';

const NOW = Date.parse('2026-12-27T10:00:00Z');
const later = (m: number) => new Date(NOW + m * 60_000).toISOString();
const profile = { id: 'u2', username: 'kira', display_name: 'Kira', languages: null };

describe('parseMyPlayNow', () => {
  it('reads plain, wrapped and JSON rows', () => {
    const row = { game_id: 'valorant', until: later(30), note: 'need a duelist' };
    expect(parseMyPlayNow(row, NOW)).toEqual(row);
    expect(parseMyPlayNow({ get_my_play_now: row }, NOW)).toEqual(row);
    expect(parseMyPlayNow(JSON.stringify(row), NOW)).toEqual(row);
  });
  it('treats ended or empty as not live', () => {
    expect(parseMyPlayNow({ game_id: 'valorant', until: later(-1) }, NOW)).toBeNull();
    expect(parseMyPlayNow(null, NOW)).toBeNull();
    expect(parseMyPlayNow({ game_id: 'valorant', until: later(10), note: '' }, NOW)?.note).toBeNull();
  });
});

describe('parsePlayNowList', () => {
  it('keeps valid live rows and cleans profiles', () => {
    const rows = [
      { profile, game_id: 'valorant', until: later(20), note: null, is_friend: true, plays_my_game: true },
      { profile, game_id: 'cs2', until: later(-5) },
      { profile: { id: 'x' }, game_id: 'cs2', until: later(5) },
      'junk',
    ];
    const out = parsePlayNowList(rows, NOW);
    expect(out).toHaveLength(1);
    expect(out[0]!.profile.languages).toEqual([]);
    expect(out[0]!.is_friend).toBe(true);
  });
});

describe('timeLeftLabel', () => {
  it('reads naturally', () => {
    expect(timeLeftLabel(later(42), NOW)).toBe('42 min left');
    expect(timeLeftLabel(later(60), NOW)).toBe('1 h left');
    expect(timeLeftLabel(later(70), NOW)).toBe('1 h 10 min left');
    expect(timeLeftLabel(later(0.5), NOW)).toBe('ending now');
  });
});
