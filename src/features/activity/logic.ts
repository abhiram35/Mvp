// Activity screen rules (pure, unit-tested): merge notifications with grouped GGs, filter by
// kind, group by time like Instagram (New / Today / This week / Earlier).
import type { AppNotification, NotificationType } from '../../lib/types';

export interface GgLiker {
  id: string;
  username: string;
  display_name: string;
  avatar_url: string | null;
}

/** get_activity_ggs() row (0037). */
export interface GgGroup {
  kind: 'clip' | 'post';
  item_id: string;
  title: string | null;
  platform: string | null;
  video_id: string | null;
  thumb: string | null;
  gg_count: number;
  last_at: string;
  likers: GgLiker[];
}

export type ActivityFilter = 'all' | 'requests' | 'ggs' | 'comments';

export const ACTIVITY_FILTERS: readonly { value: ActivityFilter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'requests', label: 'Requests' },
  { value: 'ggs', label: 'GGs' },
  { value: 'comments', label: 'Comments' },
];

const REQUEST_TYPES: readonly NotificationType[] = ['friend_request', 'team_invite', 'lfg_request', 'scrim_request', 'party_invite'];
const COMMENT_TYPES: readonly NotificationType[] = ['community_reply', 'clip_comment', 'community_solution'];

export function notificationFilter(type: NotificationType): Exclude<ActivityFilter, 'all' | 'ggs'> | null {
  if (REQUEST_TYPES.includes(type)) return 'requests';
  if (COMMENT_TYPES.includes(type)) return 'comments';
  return null;
}

export type ActivityItem =
  | { kind: 'notification'; key: string; at: string; unread: boolean; n: AppNotification }
  | { kind: 'ggs'; key: string; at: string; unread: boolean; g: GgGroup };

/** Notifications + GG groups, newest first, filtered. GG groups are "new" when newer than `ggSeenAt`. */
export function buildActivity(notifications: readonly AppNotification[], ggs: readonly GgGroup[], filter: ActivityFilter, ggSeenAt: number): ActivityItem[] {
  const out: ActivityItem[] = [];
  if (filter !== 'ggs') {
    for (const n of notifications) {
      if (filter !== 'all' && notificationFilter(n.type) !== filter) continue;
      out.push({ kind: 'notification', key: `n-${n.id}`, at: n.created_at, unread: !n.read_at, n });
    }
  }
  if (filter === 'all' || filter === 'ggs') {
    for (const g of ggs) {
      out.push({ kind: 'ggs', key: `g-${g.kind}-${g.item_id}`, at: g.last_at, unread: new Date(g.last_at).getTime() > ggSeenAt, g });
    }
  }
  return out.sort((a, b) => b.at.localeCompare(a.at));
}

export type SectionTitle = 'New' | 'Today' | 'This week' | 'Earlier';

const DAY = 24 * 3600_000;

/** Instagram-style groups. Unread items go to "New" whatever their age. */
export function sectionFor(item: Pick<ActivityItem, 'at' | 'unread'>, now: number): SectionTitle {
  if (item.unread) return 'New';
  const t = new Date(item.at).getTime();
  const startOfToday = new Date(now);
  startOfToday.setHours(0, 0, 0, 0);
  if (t >= startOfToday.getTime()) return 'Today';
  if (t >= now - 7 * DAY) return 'This week';
  return 'Earlier';
}

export type ActivityRow = { type: 'header'; key: string; title: SectionTitle } | { type: 'item'; key: string; item: ActivityItem };

export function withSections(items: readonly ActivityItem[], now: number): ActivityRow[] {
  const order: SectionTitle[] = ['New', 'Today', 'This week', 'Earlier'];
  const groups = new Map<SectionTitle, ActivityItem[]>();
  for (const it of items) {
    const s = sectionFor(it, now);
    groups.set(s, [...(groups.get(s) ?? []), it]);
  }
  const rows: ActivityRow[] = [];
  for (const s of order) {
    const list = groups.get(s);
    if (!list || list.length === 0) continue;
    rows.push({ type: 'header', key: `h-${s}`, title: s });
    for (const it of list) rows.push({ type: 'item', key: it.key, item: it });
  }
  return rows;
}

/** "kira GG'd your clip", "kira and zen GG'd your post", "kira and 4 others GG'd your clip". */
export function ggSentence(g: Pick<GgGroup, 'kind' | 'gg_count' | 'likers'>): { lead: string; rest: string } {
  const what = g.kind === 'clip' ? 'your clip' : 'your post';
  const names = g.likers.map((l) => l.username || l.display_name || 'Someone');
  const first = names[0] ?? 'Someone';
  if (g.gg_count <= 1) return { lead: first, rest: ` GG'd ${what}` };
  if (g.gg_count === 2 && names[1]) return { lead: `${first} and ${names[1]}`, rest: ` GG'd ${what}` };
  const others = g.gg_count - 1;
  return { lead: first, rest: ` and ${others} ${others === 1 ? 'other' : 'others'} GG'd ${what}` };
}

/** Compact time like Instagram: "now", "5m", "3h", "2d", "4w". */
export function shortAgo(iso: string, now: number): string {
  const diff = Math.max(0, now - new Date(iso).getTime());
  if (Number.isNaN(diff)) return '';
  const m = Math.floor(diff / 60_000);
  if (m < 1) return 'now';
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h`;
  const d = Math.floor(h / 24);
  if (d < 7) return `${d}d`;
  return `${Math.floor(d / 7)}w`;
}

/** Badge: unread notifications + GG groups newer than the last visit. */
export function activityBadge(unreadNotifications: number, ggs: readonly Pick<GgGroup, 'last_at'>[], ggSeenAt: number): number {
  return unreadNotifications + ggs.filter((g) => new Date(g.last_at).getTime() > ggSeenAt).length;
}
