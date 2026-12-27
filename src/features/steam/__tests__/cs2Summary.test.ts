import { cs2Summary } from '../Cs2StatsPanel';

describe('Statistics summary line', () => {
  it('shows K/D and headshot share', () => {
    const stats = { kills: 420, deaths: 736, headshots: 105, mvps: 1, rounds: 300, rounds_won: 99, matches_played: 0, matches_won: 0, hours: 0.6 };
    expect(cs2Summary(stats as never)).toBe('CS2 · K/D 0.57 · 25% headshots');
  });
});
