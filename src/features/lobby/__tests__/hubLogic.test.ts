import { translatorFor } from '../../../lib/i18n';
import { cupWhenT, hubTilesT, pickNextCup } from '../logic';

jest.mock('../../../lib/supabase', () => ({ supabase: {} }));

const en = translatorFor('en');
const hi = translatorFor('hi');

describe('hubTilesT', () => {
  it('shows real counts', () => {
    const t = hubTilesT(en, { lobbies: 12, scrims: 4, cups: 1 });
    expect(t.lobby).toEqual({ title: '12 open lobbies', subtitle: 'Jump into a squad' });
    expect(t.scrims).toEqual({ title: '4 open scrims', subtitle: 'Practice vs teams' });
  });

  it('uses singular copy for one', () => {
    const t = hubTilesT(en, { lobbies: 1, scrims: 1, cups: null });
    expect(t.lobby.title).toBe('1 open lobby');
    expect(t.scrims.title).toBe('1 open scrim');
  });

  it('says so when there are none', () => {
    const t = hubTilesT(en, { lobbies: 0, scrims: 0, cups: 0 });
    expect(t.lobby.title).toBe('No open lobbies');
    expect(t.scrims.title).toBe('No open scrims');
  });

  it.each([null, { lobbies: null, scrims: null, cups: null }])('never invents a number when counts are unknown (%j)', (counts) => {
    const t = hubTilesT(en, counts);
    for (const tile of [t.lobby, t.scrims]) expect(`${tile.title} ${tile.subtitle}`).not.toMatch(/\d/);
  });

  it('speaks Hindi and keeps game terms', () => {
    const t = hubTilesT(hi, { lobbies: 3, scrims: 2, cups: null });
    expect(t.lobby.title).toBe('3 खुले Lobby');
    expect(t.scrims.title).toBe('2 खुले Scrims');
  });
});

describe('pickNextCup', () => {
  const now = Date.parse('2026-06-10T12:00:00Z');
  const cup = (id: string, status: 'registration' | 'live' | 'completed' | 'cancelled', starts_at: string) => ({ id, status, starts_at });

  it('picks the soonest cup that is open for registration and has not started', () => {
    const list = [
      cup('past', 'registration', '2026-06-09T12:00:00Z'),
      cup('live', 'live', '2026-06-10T10:00:00Z'),
      cup('later', 'registration', '2026-06-20T12:00:00Z'),
      cup('soon', 'registration', '2026-06-12T12:00:00Z'),
    ];
    expect(pickNextCup(list, now)?.id).toBe('soon');
  });

  it('returns null when nothing is upcoming', () => {
    expect(pickNextCup([], now)).toBeNull();
    expect(pickNextCup([cup('x', 'completed', '2026-06-20T12:00:00Z'), cup('bad', 'registration', 'nope')], now)).toBeNull();
  });
});

describe('cupWhenT', () => {
  const at = (y: number, m: number, d: number, h: number, min = 0) => new Date(y, m, d, h, min).toISOString();
  const now = new Date(2026, 5, 10, 9, 0).getTime(); // Wed 10 Jun 2026, local time

  it('says Today / Tomorrow', () => {
    expect(cupWhenT(en, at(2026, 5, 10, 19), now, 'en-US')).toMatch(/^Today 7\s?PM$/);
    expect(cupWhenT(en, at(2026, 5, 11, 19, 30), now, 'en-US')).toMatch(/^Tomorrow 7:30\s?PM$/);
    expect(cupWhenT(hi, at(2026, 5, 11, 19), now, 'hi-IN')).toMatch(/^कल /);
  });

  it('names the weekday within a week, the date after that', () => {
    expect(cupWhenT(en, at(2026, 5, 13, 19), now, 'en-US')).toMatch(/^Saturday 7\s?PM$/);
    expect(cupWhenT(en, at(2026, 5, 24, 19), now, 'en-US')).toMatch(/^Jun 24, 7\s?PM$/);
  });

  it('is empty for a bad date', () => {
    expect(cupWhenT(en, 'nope', now, 'en-US')).toBe('');
  });
});
