import { ringProgress } from '../LevelRing';

describe('ringProgress', () => {
  it('is the share of XP towards the next level, clamped to 0–1', () => {
    expect(ringProgress(25, 100)).toBeCloseTo(0.25);
    expect(ringProgress(150, 100)).toBe(1);
    expect(ringProgress(0, 100)).toBe(0);
    expect(ringProgress(-5, 100)).toBe(0);
  });
  it('handles missing or broken numbers', () => {
    expect(ringProgress(null, 100)).toBe(0);
    expect(ringProgress(10, 0)).toBe(1);
    expect(ringProgress(undefined, undefined)).toBe(0);
    expect(ringProgress(Number.NaN, 50)).toBe(0);
  });
});
