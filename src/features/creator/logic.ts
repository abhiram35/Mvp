// Creator v1 rules (pure, unit-tested). Contract: docs/CREATOR.md, migration 0040.

export interface FollowSummary {
  /** null when the player hides it (you always see your own). */
  followers: number | null;
  following: number;
  hidden: boolean;
  i_follow: boolean;
  follows_me: boolean;
  can_follow: boolean;
}

export interface TopClip {
  id: string;
  title: string;
  platform: string;
  video_id: string;
  thumb: string | null;
  created_at: string;
  view_count: number;
  gg_count: number;
  comment_count: number;
  views_period: number;
}

export interface CreatorStats {
  days: number;
  since: string;
  clips: number;
  clips_period: number;
  views: number;
  views_period: number;
  ggs: number;
  ggs_period: number;
  comments: number;
  comments_period: number;
  shares_period: number;
  followers: number;
  followers_period: number;
  daily: { day: string; views: number }[];
  top_clips: TopClip[];
}

export interface FollowRow {
  profile: { id: string; username: string; display_name: string; avatar_url: string | null };
  followed_at: string;
  mutual: boolean;
}

export const STAT_PERIODS = [
  { value: 7, label: '7 days' },
  { value: 30, label: '30 days' },
  { value: 90, label: '90 days' },
] as const;
export type StatPeriod = (typeof STAT_PERIODS)[number]['value'];

/** A view counts after this long on screen. */
export const VIEW_AFTER_MS = 3000;

const n = (v: unknown) => {
  const x = typeof v === 'number' ? v : typeof v === 'string' ? Number(v) : NaN;
  return Number.isFinite(x) && x > 0 ? Math.floor(x) : 0;
};
const s = (v: unknown, fallback = '') => (typeof v === 'string' ? v : fallback);
const obj = (v: unknown): Record<string, unknown> | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null);

export function parseFollowSummary(raw: unknown): FollowSummary | null {
  const o = obj(raw);
  if (!o) return null;
  return {
    followers: o.followers === null || o.followers === undefined ? null : n(o.followers),
    following: n(o.following),
    hidden: o.hidden === true,
    i_follow: o.i_follow === true,
    follows_me: o.follows_me === true,
    can_follow: o.can_follow === true,
  };
}

export function parseCreatorStats(raw: unknown): CreatorStats | null {
  const o = obj(raw);
  if (!o) return null;
  const daily = Array.isArray(o.daily)
    ? o.daily.map(obj).filter((d): d is Record<string, unknown> => !!d).map((d) => ({ day: s(d.day), views: n(d.views) }))
    : [];
  const top = Array.isArray(o.top_clips)
    ? o.top_clips
        .map(obj)
        .filter((c): c is Record<string, unknown> => !!c && typeof c.id === 'string')
        .map((c) => ({
          id: c.id as string,
          title: s(c.title, 'Clip'),
          platform: s(c.platform),
          video_id: s(c.video_id),
          thumb: typeof c.thumb === 'string' && c.thumb ? c.thumb : null,
          created_at: s(c.created_at),
          view_count: n(c.view_count),
          gg_count: n(c.gg_count),
          comment_count: n(c.comment_count),
          views_period: n(c.views_period),
        }))
    : [];
  return {
    days: n(o.days) || 7,
    since: s(o.since),
    clips: n(o.clips),
    clips_period: n(o.clips_period),
    views: n(o.views),
    views_period: n(o.views_period),
    ggs: n(o.ggs),
    ggs_period: n(o.ggs_period),
    comments: n(o.comments),
    comments_period: n(o.comments_period),
    shares_period: n(o.shares_period),
    followers: n(o.followers),
    followers_period: n(o.followers_period),
    daily,
    top_clips: top,
  };
}

export function parseFollowRows(raw: unknown): FollowRow[] {
  if (!Array.isArray(raw)) return [];
  const out: FollowRow[] = [];
  for (const r of raw) {
    const o = obj(r);
    const p = obj(o?.profile);
    if (!o || !p || typeof p.id !== 'string') continue;
    out.push({
      profile: {
        id: p.id,
        username: s(p.username),
        display_name: s(p.display_name) || s(p.username) || 'Player',
        avatar_url: typeof p.avatar_url === 'string' ? p.avatar_url : null,
      },
      followed_at: s(o.followed_at),
      mutual: o.mutual === true,
    });
  }
  return out;
}

/** The follow button's words: Follow · Follow back · Following. */
export function followButtonLabel(f: Pick<FollowSummary, 'i_follow' | 'follows_me'>): string {
  if (f.i_follow) return 'Following';
  return f.follows_me ? 'Follow back' : 'Follow';
}

/** Optimistic summary after tapping Follow / Following. */
export function toggledFollow(f: FollowSummary): FollowSummary {
  const delta = f.i_follow ? -1 : 1;
  return {
    ...f,
    i_follow: !f.i_follow,
    followers: f.followers === null ? null : Math.max(0, f.followers + delta),
  };
}

/** "+12 this week" style change line, or null when nothing changed. */
export function changeLabel(value: number, days: number): string | null {
  if (value <= 0) return null;
  const when = days === 7 ? 'this week' : `in ${days} days`;
  return `+${value} ${when}`;
}

/** Bar heights (0..1) for the daily views chart; all zero when there were no views. */
export function barHeights(daily: readonly { views: number }[]): number[] {
  const max = daily.reduce((m, d) => Math.max(m, d.views), 0);
  return daily.map((d) => (max > 0 ? d.views / max : 0));
}

/** Short day label for the chart ends: "21 Dec". */
export function shortDay(day: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(day);
  if (!m) return '';
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${Number(m[3])} ${months[Number(m[2]) - 1] ?? ''}`.trim();
}

/** One line under the profile's Creator stats row. */
export function creatorTeaser(stats: Pick<CreatorStats, 'clips' | 'views_period' | 'days'> | null): string {
  if (!stats) return 'Views, GGs and followers for your clips';
  if (stats.clips === 0) return 'Post a clip to start seeing views';
  const v = stats.views_period;
  return `${v.toLocaleString('en-US')} ${v === 1 ? 'view' : 'views'} ${stats.days === 7 ? 'this week' : `in ${stats.days} days`}`;
}
