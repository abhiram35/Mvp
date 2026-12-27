import { isNewPlayer } from '../welcome';

jest.mock('@react-native-async-storage/async-storage', () => ({ getItem: jest.fn(), setItem: jest.fn() }));

describe('isNewPlayer', () => {
  const now = Date.parse('2026-12-27T10:00:00Z');
  it('is true for two days after the profile is created', () => {
    expect(isNewPlayer('2026-12-27T09:00:00Z', now)).toBe(true);
    expect(isNewPlayer('2026-12-25T10:30:00Z', now)).toBe(true);
  });
  it('is false for older, future or missing dates', () => {
    expect(isNewPlayer('2026-12-25T09:00:00Z', now)).toBe(false);
    expect(isNewPlayer('2026-12-28T09:00:00Z', now)).toBe(false);
    expect(isNewPlayer(null, now)).toBe(false);
    expect(isNewPlayer('not a date', now)).toBe(false);
  });
});
