import { translatorFor } from '../../../lib/i18n';
import { slotA11yLabelT, slotLabelT, expiresInLabelT } from '../../party/logic';
import type { PartySlot } from '../../party/types';
import { modeSubtitles, modeSubtitlesT } from '../logic';

jest.mock('../../../lib/supabase', () => ({ supabase: {} }));

const en = translatorFor('en');
const hi = translatorFor('hi');

describe('modeSubtitlesT', () => {
  const cases = [null, { scrims: null, cups: 2, lobbies: 0 }, { scrims: 7, cups: 0, lobbies: 12 }];
  it.each(cases)('matches the English modeSubtitles for %j', (counts) => {
    expect(modeSubtitlesT(en, counts)).toEqual(modeSubtitles(counts));
  });

  it('speaks Hindi but keeps game terms', () => {
    expect(modeSubtitlesT(hi, { scrims: 7, cups: 0, lobbies: 0 })).toEqual({ scrims: '7 खुले', cups: 'आने वाले Cups', lobbies: 'खुद होस्ट करें' });
  });
});

describe('party slot labels', () => {
  const member = { profile_id: 'a', display_name: 'Ava', username: 'ava', avatar_url: null, ready: true, joined_at: '2026-01-01' };
  const ready: PartySlot = { kind: 'member', member, leader: false, me: false };
  const mine: PartySlot = { kind: 'member', member: { ...member, ready: false }, leader: true, me: true };
  const empty: PartySlot = { kind: 'empty' };

  it('matches the English originals', () => {
    expect(slotLabelT(en, ready)).toBe('READY');
    expect(slotLabelT(en, mine)).toBe('LEADER');
    expect(slotLabelT(en, empty)).toBe('');
    expect(slotA11yLabelT(en, mine)).toBe('You, Ava, party leader, not ready');
    expect(slotA11yLabelT(en, empty)).toBe('Empty slot. Invite a friend');
  });

  it('translates to Hindi', () => {
    expect(slotLabelT(hi, ready)).toBe('रेडी');
    expect(slotA11yLabelT(hi, ready)).toBe('Ava, रेडी');
    expect(slotA11yLabelT(hi, empty)).toBe('खाली स्लॉट। किसी दोस्त को बुलाएँ');
  });

  it('formats invite expiry in both languages', () => {
    const now = 1_000_000;
    expect(expiresInLabelT(en, now + 5 * 60_000, now)).toBe('expires in 5 min');
    expect(expiresInLabelT(hi, now + 5 * 60_000, now)).toBe('5 मिनट में एक्सपायर');
    expect(expiresInLabelT(en, now + 90 * 60_000, now)).toBe('expires in 1 h');
  });
});
