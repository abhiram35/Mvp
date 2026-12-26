import { cs2Tiles, hasCs2Stats } from '../cs2';
import type { Cs2Stats } from '../../../lib/types';

const base: Cs2Stats = {
  kills: 1200,
  deaths: 1000,
  headshots: 540,
  mvps: 2100,
  rounds: 0,
  rounds_won: 0,
  matches_played: 300,
  matches_won: 156,
  shots_fired: 0,
  shots_hit: 0,
  hours: 100,
};

describe('Counter-Strike stat tiles', () => {
  it('shows K/D, headshot share, match win rate and MVPs', () => {
    expect(cs2Tiles(base)).toEqual([
      { value: '1.20', label: 'K/D' },
      { value: '45%', label: 'Headshots' },
      { value: '52%', label: 'Match wins' },
      { value: '2,100', label: 'MVPs' },
    ]);
  });

  it('falls back to round wins, then kills, and never divides by zero', () => {
    expect(cs2Tiles({ ...base, matches_played: 0, rounds: 40, rounds_won: 22 })[2]).toEqual({ value: '55%', label: 'Round wins' });
    expect(cs2Tiles({ ...base, matches_played: 0, rounds: 0 })[2]).toEqual({ value: '1,200', label: 'Kills' });
    expect(cs2Tiles({ ...base, deaths: 0, kills: 7 })[0].value).toBe('7.00');
    expect(cs2Tiles({ ...base, kills: 0, deaths: 3 })[1].value).toBe('0%');
  });

  it('hides empty or missing stats', () => {
    expect(hasCs2Stats(null)).toBe(false);
    expect(hasCs2Stats(undefined)).toBe(false);
    expect(hasCs2Stats({ ...base, kills: 0, deaths: 0 })).toBe(false);
    expect(hasCs2Stats(base)).toBe(true);
  });
});
