// Shared helpers for the community data modules: RPC result normalisers, error mapping, ids.
import { pausedMessageFor, supabase } from '../../lib/supabase';
import { friendlyServerCode, plainErrorMessage } from '../../lib/serverErrors';
import type {
  CommunityPost,
  CommunityPostSummary,
  CommunityReply,
  CommunityReplyItem,
  GgToggleResult,
} from '../../lib/types';

export const FEED_PAGE_SIZE = 20;

type AuthorLite = CommunityPostSummary['author'];

// ── Normalising RPC results ─────────────────────────────────────────────────
// `returns setof jsonb` / composite rows can arrive as plain objects, as JSON strings,
// or wrapped in a single column (e.g. { list_community_posts: {...} }).

export function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

export function asObject(v: unknown): Record<string, unknown> | null {
  if (typeof v === 'string') {
    try {
      const parsed: unknown = JSON.parse(v);
      return isObject(parsed) ? parsed : null;
    } catch {
      return null;
    }
  }
  return isObject(v) ? v : null;
}

/** Unwraps a single-jsonb-column row when the expected key is missing. */
export function unwrap(raw: unknown, expectedKey: string): Record<string, unknown> | null {
  let row = asObject(raw);
  if (!row) return null;
  if (!(expectedKey in row)) {
    const values = Object.values(row);
    if (values.length === 1) row = asObject(values[0]);
  }
  return row;
}

export function toList(data: unknown): unknown[] {
  if (Array.isArray(data)) return data;
  return data == null ? [] : [data];
}

export function num(v: unknown): number {
  const n = Number(v);
  return Number.isFinite(n) ? Math.max(0, Math.round(n)) : 0;
}

export function str(v: unknown, fallback = ''): string {
  return typeof v === 'string' ? v : fallback;
}

export function normaliseAuthor(raw: unknown, fallbackId: string): AuthorLite {
  const a = asObject(raw);
  return {
    id: str(a?.id, fallbackId),
    username: str(a?.username),
    display_name: str(a?.display_name) || str(a?.username) || 'Player',
    avatar_url: typeof a?.avatar_url === 'string' ? a.avatar_url : null,
  };
}

export function normalisePost(raw: unknown): CommunityPost | null {
  const p = asObject(raw);
  if (!p || typeof p.id !== 'string') return null;
  return {
    id: p.id,
    author_id: str(p.author_id),
    kind: p.kind === 'question' || p.kind === 'event' || p.kind === 'news' ? p.kind : 'take',
    game_id: typeof p.game_id === 'string' && p.game_id ? p.game_id : null,
    title: str(p.title),
    body: str(p.body),
    is_spoiler: p.is_spoiler === true,
    is_sensitive: p.is_sensitive === true,
    solved_reply_id: typeof p.solved_reply_id === 'string' ? p.solved_reply_id : null,
    gg_count: num(p.gg_count),
    reply_count: num(p.reply_count),
    last_activity_at: str(p.last_activity_at) || str(p.created_at),
    created_at: str(p.created_at),
    updated_at: str(p.updated_at) || str(p.created_at),
    images: Array.isArray(p.images) ? p.images.filter((x): x is string => typeof x === 'string' && x.length > 0).slice(0, 4) : [],
    tournament_id: typeof p.tournament_id === 'string' && p.tournament_id ? p.tournament_id : null,
    link_url: typeof p.link_url === 'string' && /^https:\/\/\S+$/.test(p.link_url) ? p.link_url : null,
    source_name: typeof p.source_name === 'string' && p.source_name.trim() ? p.source_name.trim() : null,
  };
}

export function normaliseSummary(raw: unknown): CommunityPostSummary | null {
  const row = unwrap(raw, 'post');
  if (!row) return null;
  const post = normalisePost(row.post);
  if (!post) return null;
  return {
    post,
    author: normaliseAuthor(row.author, post.author_id),
    has_gg: row.has_gg === true,
    is_solved: row.is_solved === true || (post.kind === 'question' && post.solved_reply_id !== null),
  };
}

export function normaliseReply(raw: unknown): CommunityReply | null {
  const r = asObject(raw);
  if (!r || typeof r.id !== 'string') return null;
  return {
    id: r.id,
    post_id: str(r.post_id),
    author_id: str(r.author_id),
    body: str(r.body),
    is_sensitive: r.is_sensitive === true,
    gg_count: num(r.gg_count),
    created_at: str(r.created_at),
    updated_at: str(r.updated_at) || str(r.created_at),
  };
}

export function normaliseReplyItem(raw: unknown): CommunityReplyItem | null {
  const row = unwrap(raw, 'reply');
  if (!row) return null;
  const reply = normaliseReply(row.reply);
  if (!reply) return null;
  return {
    reply,
    author: normaliseAuthor(row.author, reply.author_id),
    has_gg: row.has_gg === true,
    is_solution: row.is_solution === true,
  };
}

export function normalisePostSummaries(data: unknown): CommunityPostSummary[] {
  return toList(data).map(normaliseSummary).filter((s): s is CommunityPostSummary => s !== null);
}

export function normaliseReplyItems(data: unknown): CommunityReplyItem[] {
  return toList(data).map(normaliseReplyItem).filter((r): r is CommunityReplyItem => r !== null);
}

export function normaliseGgResult(data: unknown): GgToggleResult | null {
  const row = unwrap(toList(data)[0], 'has_gg');
  if (!row || typeof row.has_gg !== 'boolean') return null;
  return { has_gg: row.has_gg, gg_count: num(row.gg_count) };
}

export function messageOf(e: unknown): string {
  return (e as { message?: string })?.message ?? 'Something went wrong. Please try again.';
}

export function errorCode(e: unknown): string | null {
  const code = (e as { code?: unknown })?.code;
  return typeof code === 'string' ? code : null;
}

/** The server's "Post not found" / "Reply not found" (P0002). */
export function isNotFoundError(e: unknown): boolean {
  return errorCode(e) === 'P0002';
}

/** "You cannot GG your own post/reply" (22023). */
export function isOwnGgError(e: unknown): boolean {
  return errorCode(e) === '22023';
}

/** Short, user-safe message for community errors. */
export function communityErrorMessage(e: unknown): string {
  const known = friendlyServerCode(e);
  if (known) return known;
  switch (errorCode(e)) {
    case 'P0002':
    case '23503': // foreign key: the post / reply was deleted meanwhile
      return 'This was deleted or is no longer available.';
    case '42501':
      // Also the code for RLS refusals (a paused account, replying across a block), not just set_solution.
      return /row-level security|permission denied/i.test(messageOf(e))
        ? (pausedMessageFor(e) ?? "You can't do that on this post.")
        : plainErrorMessage(e);
    default:
      return plainErrorMessage(e);
  }
}

/** updated_at later than created_at means the author edited it. */
export function wasEdited(row: { created_at: string; updated_at: string }): boolean {
  const c = new Date(row.created_at).getTime();
  const u = new Date(row.updated_at).getTime();
  return Number.isFinite(c) && Number.isFinite(u) && u - c > 1000;
}

/** Unique channel names so two mounted screens never share a channel. */
export function channelName(base: string): string {
  return `${base}-${Math.random().toString(36).slice(2, 10)}`;
}

export async function requireUserId(): Promise<string> {
  const { data } = await supabase.auth.getSession();
  const id = data.session?.user.id;
  if (!id) throw new Error('You need to be signed in.');
  return id;
}
