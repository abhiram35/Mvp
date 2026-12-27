import { latestReceipt } from '../receipts';
import { containsBlockedTerm, normaliseForCheck } from '../e2ee/blocked';

const msg = (id: string, sender: string, at: string, pending = false) => ({ id, sender_id: sender, created_at: at, pending });
const names: Record<string, string> = { kira: 'Kira', zed: 'Zed', mo: 'Mo', ana: 'Ana' };
const nameOf = (id: string) => names[id] ?? id;

describe('read receipts', () => {
  const thread = [msg('m3', 'me', '2026-12-27T07:00:00Z'), msg('m2', 'kira', '2026-12-27T06:59:00Z')];

  it('DM: Seen once they have read past my newest message, otherwise Sent', () => {
    expect(latestReceipt(thread, 'me', new Map([['kira', '2026-12-27T07:00:05Z']]), nameOf, false)).toEqual({ messageId: 'm3', label: 'Seen' });
    expect(latestReceipt(thread, 'me', new Map([['kira', '2026-12-27T06:59:30Z']]), nameOf, false)).toEqual({ messageId: 'm3', label: 'Sent' });
    expect(latestReceipt(thread, 'me', new Map([['kira', null]]), nameOf, false)?.label).toBe('Sent');
  });

  it('nothing when the newest message is theirs, and pending messages are skipped', () => {
    expect(latestReceipt([thread[1]!], 'me', new Map(), nameOf, false)).toBeNull();
    expect(latestReceipt([msg('tmp', 'me', '2026-12-27T07:01:00Z', true), ...thread], 'me', new Map([['kira', '2026-12-27T07:00:05Z']]), nameOf, false)).toEqual({ messageId: 'm3', label: 'Seen' });
  });

  it('groups: who has seen it', () => {
    const read = new Map<string, string | null>([['me', '2026-12-27T07:00:00Z'], ['kira', '2026-12-27T07:01:00Z'], ['zed', '2026-12-27T07:02:00Z'], ['mo', null]]);
    expect(latestReceipt(thread, 'me', read, nameOf, true)?.label).toBe('Seen by Kira, Zed');
    read.set('mo', '2026-12-27T07:03:00Z');
    read.set('ana', '2026-12-27T07:03:00Z');
    expect(latestReceipt(thread, 'me', read, nameOf, true)?.label).toBe('Seen by Kira and 3 others');
    expect(latestReceipt(thread, 'me', new Map(), nameOf, true)?.label).toBe('Sent');
  });
});

describe('on-device check for encrypted messages', () => {
  const terms = ['slurword', 'kill yourself'];
  it('finds whole words and phrases, leetspeak and spacing included', () => {
    expect(containsBlockedTerm('you SLURWORD', terms)).toBe(true);
    expect(containsBlockedTerm('5lurw0rd!!', terms)).toBe(true);
    expect(containsBlockedTerm('s l u r w o r d', terms)).toBe(true);
    expect(containsBlockedTerm('just kill   yourself', terms)).toBe(true);
    expect(containsBlockedTerm('skill yourself up', terms)).toBe(false);
    expect(containsBlockedTerm('nice clutch', terms)).toBe(false);
    expect(normaliseForCheck('Héllo!!')).toBe(' hello ');
  });
});
