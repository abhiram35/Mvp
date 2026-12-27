import { achievements } from '../achievements';
import { rankTier, splitRankLabel } from '../rank';

describe('rankTier', () => {
  it('knows the tiers of the big games, top tiers first', () => {
    expect(rankTier('Diamond 2')).toMatchObject({ name: 'Diamond', power: 6 });
    expect(rankTier('VALORANT · Immortal 1')?.name).toBe('Immortal');
    expect(rankTier('Grandmaster')?.name).toBe('Grandmaster');
    expect(rankTier('Master')?.name).toBe('Master');
    expect(rankTier('Global Elite')?.name).toBe('Global Elite');
    expect(rankTier('Conqueror')?.power).toBe(9);
    expect(rankTier('Crown V')?.name).toBe('Crown');
    expect(rankTier('Plat 3')?.name).toBe('Platinum');
    expect(rankTier('3200 MMR')).toBeNull();
    expect(rankTier('')).toBeNull();
    expect(rankTier(null)).toBeNull();
  });
  it('splits "Game · Rank" labels', () => {
    expect(splitRankLabel('VALORANT · Diamond 2')).toEqual({ game: 'VALORANT', rank: 'Diamond 2' });
    expect(splitRankLabel('Gold')).toEqual({ game: null, rank: 'Gold' });
    expect(splitRankLabel(' ')).toBeNull();
  });
});

describe('achievements', () => {
  const base = { games: 14, friends: 3, followers: 0, clips: 3, level: 1, rank: 'VALORANT · Diamond', solutions: 0, goodRatings: 0 };
  it('unlocks from the profile numbers and lists unlocked badges first', () => {
    const list = achievements(base);
    const unlocked = list.filter((a) => a.unlocked).map((a) => a.id);
    expect(unlocked).toEqual(['squad', 'ranked', 'collector', 'camera']);
    expect(list.slice(0, 4).every((a) => a.unlocked)).toBe(true);
    const reel = list.find((a) => a.id === 'reel')!;
    expect(reel.remaining).toBe('7 more clips');
    expect(reel.progress).toBeCloseTo(0.3);
    expect(list.find((a) => a.id === 'veteran')!.remaining).toBe('4 more levels');
  });
  it('unknown numbers stay locked without a count', () => {
    const fans = achievements({ ...base, followers: null }).find((a) => a.id === 'fans')!;
    expect(fans).toMatchObject({ unlocked: false, progress: 0, remaining: null });
    expect(achievements({ ...base, rank: null }).find((a) => a.id === 'ranked')!.unlocked).toBe(false);
    expect(achievements({ ...base, friends: 1 }).find((a) => a.id === 'squad')!.remaining).toBe('2 more friends');
  });
});
