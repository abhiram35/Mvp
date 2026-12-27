import { buildShareTargets, MAX_SHARE_RECIPIENTS, parseShareResults, shareSummary, toggleRecipient } from '../share';

const dm = (id: string, title: string, at: string, is_group = false) => ({
  is_group,
  other_profile_id: is_group ? null : id,
  title,
  avatar_url: null,
  last_message_at: at,
});
const friend = (id: string, display_name: string, username: string) => ({ id, display_name, username, avatar_url: null });

describe('share targets', () => {
  const dms = [dm('b', 'Bee', '2026-12-27T09:00:00Z'), dm('a', 'Ace', '2026-12-27T10:00:00Z'), dm('g', 'Squad', '2026-12-27T11:00:00Z', true)];
  const friends = [friend('z', 'Zed', 'zed'), friend('a', 'Ace Player', 'ace'), friend('m', 'Mo', 'mo_op')];

  it('puts recent chats first (newest first), then friends A–Z, each person once, no groups', () => {
    const list = buildShareTargets(dms, friends, '');
    expect(list.map((x) => x.id)).toEqual(['a', 'b', 'm', 'z']);
    expect(list[0]).toMatchObject({ name: 'Ace Player', username: 'ace', recent: true });
    expect(list[2]).toMatchObject({ recent: false });
  });

  it('leaves out excluded ids and filters by name or @username', () => {
    expect(buildShareTargets(dms, friends, '', ['a']).map((x) => x.id)).toEqual(['b', 'm', 'z']);
    expect(buildShareTargets(dms, friends, '@MO_').map((x) => x.id)).toEqual(['m']);
    expect(buildShareTargets(dms, friends, 'bee').map((x) => x.id)).toEqual(['b']);
    expect(buildShareTargets(dms, friends, 'nobody')).toEqual([]);
  });

  it('caps the selection', () => {
    let sel: string[] = [];
    for (let i = 0; i < MAX_SHARE_RECIPIENTS + 3; i += 1) sel = toggleRecipient(sel, `p${i}`);
    expect(sel).toHaveLength(MAX_SHARE_RECIPIENTS);
    expect(toggleRecipient(['a', 'b'], 'a')).toEqual(['b']);
  });
});

describe('share results', () => {
  const nameOf = (id: string) => ({ a: 'Ace', b: 'Bee', c: 'Cat' })[id] ?? 'Player';

  it('parses rows', () => {
    expect(parseShareResults([{ recipient_id: 'a', ok: true, conversation_id: 'c1', error: null }, null])).toEqual([
      { recipient_id: 'a', ok: true, conversation_id: 'c1', error: null, code: null },
    ]);
    expect(parseShareResults('x')).toEqual([]);
  });

  it('summarises sends and failures', () => {
    const ok = (id: string) => ({ recipient_id: id, ok: true, conversation_id: 'x', error: null, code: null });
    const bad = (id: string, error: string) => ({ recipient_id: id, ok: false, conversation_id: null, error, code: 'dm_not_allowed' });
    expect(shareSummary([ok('a')], nameOf)).toEqual({ text: 'Sent to Ace', tone: 'ok' });
    expect(shareSummary([ok('a'), ok('b')], nameOf).text).toBe('Sent to Ace and Bee');
    expect(shareSummary([ok('a'), ok('b'), ok('c')], nameOf).text).toBe('Sent to Ace and 2 others');
    expect(shareSummary([bad('a', 'This player only accepts messages from friends.')], nameOf)).toEqual({
      text: "Couldn't send to Ace: This player only accepts messages from friends.",
      tone: 'error',
    });
    expect(shareSummary([ok('a'), bad('b', 'Nope.')], nameOf)).toEqual({ text: "Sent to Ace. Couldn't send to Bee: Nope.", tone: 'error' });
  });
});
