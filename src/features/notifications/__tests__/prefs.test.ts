import {
  ALWAYS_ON_TYPES,
  PREF_GROUPS,
  defaultPrefs,
  formatClock,
  groupMutedCount,
  isQuietNow,
  normalisePrefs,
  parseClock,
  setGroupMuted,
  setQuietEnabled,
  setTypeMuted,
  shiftClock,
  toPgTime,
} from '../prefs';

jest.mock('../../../lib/supabase', () => ({ supabase: {}, errorMessage: () => 'x' }));

const base = defaultPrefs('Asia/Kolkata');

describe('clock helpers', () => {
  it('parses HH:MM and HH:MM:SS, rejects junk', () => {
    expect(parseClock('22:30')).toBe(1350);
    expect(parseClock('08:05:00')).toBe(485);
    expect(parseClock('7:00')).toBe(420);
    expect(parseClock('24:00')).toBeNull();
    expect(parseClock('12:60')).toBeNull();
    expect(parseClock(null)).toBeNull();
    expect(parseClock('noon')).toBeNull();
  });

  it('formats and wraps around midnight', () => {
    expect(formatClock(0)).toBe('00:00');
    expect(formatClock(-5)).toBe('23:55');
    expect(formatClock(1440 + 61)).toBe('01:01');
    expect(shiftClock('23:55', 10)).toBe('00:05');
    expect(shiftClock('00:00', -60)).toBe('23:00');
  });

  it('builds the time value for the RPC', () => {
    expect(toPgTime('22:00')).toBe('22:00:00');
    expect(toPgTime('8:05')).toBe('08:05:00');
    expect(toPgTime(null)).toBeNull();
    expect(toPgTime('bad')).toBeNull();
  });

  it('knows when quiet hours apply, also across midnight', () => {
    const night = { quiet_start: '22:00', quiet_end: '08:00' };
    expect(isQuietNow(night, parseClock('23:00') ?? 0)).toBe(true);
    expect(isQuietNow(night, parseClock('03:00') ?? 0)).toBe(true);
    expect(isQuietNow(night, parseClock('08:00') ?? 0)).toBe(false);
    expect(isQuietNow(night, parseClock('12:00') ?? 0)).toBe(false);
    const day = { quiet_start: '13:00', quiet_end: '15:00' };
    expect(isQuietNow(day, parseClock('14:00') ?? 0)).toBe(true);
    expect(isQuietNow(day, parseClock('15:00') ?? 0)).toBe(false);
    expect(isQuietNow({ quiet_start: null, quiet_end: null }, 60)).toBe(false);
    expect(isQuietNow({ quiet_start: '09:00', quiet_end: '09:00' }, 540)).toBe(false);
  });
});

describe('normalisePrefs', () => {
  it('reads the RPC jsonb (object, string, array)', () => {
    const raw = { muted_types: ['message', 'clip_comment'], quiet_start: '22:00:00', quiet_end: '07:30:00', timezone: 'Europe/Paris', push_enabled: false };
    const expected = { muted_types: ['message', 'clip_comment'], quiet_start: '22:00', quiet_end: '07:30', timezone: 'Europe/Paris', push_enabled: false };
    expect(normalisePrefs(raw)).toEqual(expected);
    expect(normalisePrefs(JSON.stringify(raw))).toEqual(expected);
    expect(normalisePrefs([raw])).toEqual(expected);
  });

  it('falls back to defaults, device time zone and keeps moderation unmutable', () => {
    expect(normalisePrefs(null, 'Asia/Kolkata')).toEqual(base);
    const p = normalisePrefs({ muted_types: ['moderation', 'message', 'message', 7], quiet_start: '22:00', quiet_end: null, timezone: '' }, 'Asia/Kolkata');
    expect(p.muted_types).toEqual(['message']);
    expect(p.quiet_start).toBeNull(); // half a window is no window
    expect(p.quiet_end).toBeNull();
    expect(p.timezone).toBe('Asia/Kolkata');
    expect(p.push_enabled).toBe(true);
  });
});

describe('mutes and quiet hours', () => {
  it('mutes and unmutes a type without touching the input', () => {
    const muted = setTypeMuted(base, 'message', true);
    expect(muted.muted_types).toEqual(['message']);
    expect(base.muted_types).toEqual([]);
    expect(setTypeMuted(muted, 'message', true).muted_types).toEqual(['message']);
    expect(setTypeMuted(muted, 'message', false).muted_types).toEqual([]);
  });

  it('never mutes moderation or unknown types (same object back = no save)', () => {
    expect(setTypeMuted(base, 'moderation', true)).toBe(base);
    expect(setTypeMuted(base, 'made_up', true)).toBe(base);
    expect(ALWAYS_ON_TYPES).toContain('moderation');
    expect(PREF_GROUPS.flatMap((g) => g.types.map((t) => t.type))).not.toContain('moderation');
  });

  it('mutes a whole group and counts it', () => {
    const friends = PREF_GROUPS.find((g) => g.key === 'friends');
    if (!friends) throw new Error('missing group');
    const all = setGroupMuted(setTypeMuted(base, 'message', true), friends, true);
    expect(groupMutedCount(all, friends)).toBe(friends.types.length);
    expect(all.muted_types).toContain('message');
    const none = setGroupMuted(all, friends, false);
    expect(groupMutedCount(none, friends)).toBe(0);
    expect(none.muted_types).toEqual(['message']);
  });

  it('turns quiet hours on with 22:00-08:00 and off again', () => {
    const on = setQuietEnabled(base, true);
    expect([on.quiet_start, on.quiet_end]).toEqual(['22:00', '08:00']);
    const custom = setQuietEnabled({ ...base, quiet_start: '23:00', quiet_end: '06:00' }, true);
    expect([custom.quiet_start, custom.quiet_end]).toEqual(['23:00', '06:00']);
    const off = setQuietEnabled(on, false);
    expect([off.quiet_start, off.quiet_end]).toEqual([null, null]);
  });
});
