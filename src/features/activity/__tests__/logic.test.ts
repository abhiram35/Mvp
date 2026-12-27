import type { AppNotification } from '../../../lib/types';
import { activityBadge, buildActivity, ggSentence, notificationFilter, sectionFor, shortAgo, withSections, type GgGroup } from '../logic';

const NOW = new Date('2026-12-27T12:00:00Z').getTime();
const ago = (h: number) => new Date(NOW - h * 3600_000).toISOString();

const n = (id: string, type: AppNotification['type'], hours: number, read = true): AppNotification => ({
  id,
  recipient_id: 'me',
  type,
  title: id,
  body: null,
  data: { route: { pathname: '/notifications' } } as AppNotification['data'],
  read_at: read ? ago(hours) : null,
  created_at: ago(hours),
});
const gg = (id: string, hours: number, count: number, names: string[]): GgGroup => ({
  kind: 'clip',
  item_id: id,
  title: 'Ace',
  platform: 'youtube',
  video_id: 'x',
  thumb: null,
  gg_count: count,
  last_at: ago(hours),
  likers: names.map((u) => ({ id: u, username: u, display_name: u, avatar_url: null })),
});

describe('filters', () => {
  it('sorts notification types into Requests and Comments', () => {
    expect(notificationFilter('friend_request')).toBe('requests');
    expect(notificationFilter('scrim_request')).toBe('requests');
    expect(notificationFilter('clip_comment')).toBe('comments');
    expect(notificationFilter('community_reply')).toBe('comments');
    expect(notificationFilter('scrim_update')).toBeNull();
  });
  it('merges notifications and GGs newest first, and filters', () => {
    const items = buildActivity([n('a', 'friend_request', 1), n('b', 'clip_comment', 3)], [gg('c1', 2, 3, ['kira'])], 'all', 0);
    expect(items.map((i) => i.key)).toEqual(['n-a', 'g-clip-c1', 'n-b']);
    expect(buildActivity([n('a', 'friend_request', 1)], [gg('c1', 2, 3, ['kira'])], 'ggs', 0).map((i) => i.kind)).toEqual(['ggs']);
    expect(buildActivity([n('a', 'friend_request', 1), n('b', 'clip_comment', 3)], [], 'comments', 0).map((i) => i.key)).toEqual(['n-b']);
  });
  it('GGs are new only when newer than the last visit', () => {
    const [item] = buildActivity([], [gg('c1', 2, 1, ['kira'])], 'all', NOW - 3600_000);
    expect(item.unread).toBe(false);
    expect(buildActivity([], [gg('c1', 0.5, 1, ['kira'])], 'all', NOW - 3600_000)[0].unread).toBe(true);
  });
});

describe('sections', () => {
  it('New for unread, then Today / This week / Earlier', () => {
    expect(sectionFor({ at: ago(50), unread: true }, NOW)).toBe('New');
    expect(sectionFor({ at: ago(0.5), unread: false }, NOW)).toBe('Today');
    expect(sectionFor({ at: ago(72), unread: false }, NOW)).toBe('This week');
    expect(sectionFor({ at: ago(24 * 20), unread: false }, NOW)).toBe('Earlier');
  });
  it('adds a header before each group', () => {
    const rows = withSections(buildActivity([n('a', 'friend_request', 0.5, false), n('b', 'scrim_update', 24 * 9)], [], 'all', 0), NOW);
    expect(rows.map((r) => (r.type === 'header' ? r.title : r.key))).toEqual(['New', 'n-a', 'Earlier', 'n-b']);
  });
});

describe('GG wording', () => {
  it('one, two, or many', () => {
    expect(ggSentence(gg('c', 1, 1, ['kira']))).toEqual({ lead: 'kira', rest: " GG'd your clip" });
    expect(ggSentence(gg('c', 1, 2, ['kira', 'zen']))).toEqual({ lead: 'kira and zen', rest: " GG'd your clip" });
    expect(ggSentence(gg('c', 1, 5, ['kira', 'zen', 'ari']))).toEqual({ lead: 'kira', rest: " and 4 others GG'd your clip" });
    expect(ggSentence({ ...gg('c', 1, 1, ['kira']), kind: 'post' }).rest).toBe(" GG'd your post");
  });
});

describe('badge and time', () => {
  it('counts unread notifications plus new GG groups', () => {
    expect(activityBadge(2, [gg('a', 1, 1, []), gg('b', 30, 1, [])], NOW - 2 * 3600_000)).toBe(3);
  });
  it('short times', () => {
    expect(shortAgo(ago(0), NOW)).toBe('now');
    expect(shortAgo(ago(0.25), NOW)).toBe('15m');
    expect(shortAgo(ago(5), NOW)).toBe('5h');
    expect(shortAgo(ago(48), NOW)).toBe('2d');
    expect(shortAgo(ago(24 * 15), NOW)).toBe('2w');
  });
});
