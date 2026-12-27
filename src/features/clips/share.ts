// Sending a clip to players in chat (0039 share_clip). Pure helpers + the API call.
import { supabase } from '../../lib/supabase';

/** Someone you can send a clip to: a recent DM partner or a friend. */
export interface ShareTarget {
  id: string;
  name: string;
  username: string | null;
  avatar_url: string | null;
  /** Chatted with recently (listed first). */
  recent: boolean;
}

export interface ShareResult {
  recipient_id: string;
  ok: boolean;
  conversation_id: string | null;
  error: string | null;
  code: string | null;
}

/** At most this many players per send (share_clip refuses more). */
export const MAX_SHARE_RECIPIENTS = 15;
export const MAX_SHARE_NOTE = 500;
/** The message body the server writes when there's no note. */
export const SHARED_CLIP_BODY = 'Shared a clip';

interface RecentDm {
  is_group: boolean;
  other_profile_id: string | null;
  title: string;
  avatar_url: string | null;
  last_message_at: string;
}
interface FriendProfileLike {
  id: string;
  display_name: string;
  username: string;
  avatar_url: string | null;
}

/**
 * Recent DM partners first (newest chat first), then friends A–Z, each person once, filtered by
 * `query` (name or @username, case-insensitive). `exclude` = ids never offered (yourself, the author…).
 */
export function buildShareTargets(
  dms: readonly RecentDm[],
  friends: readonly FriendProfileLike[],
  query: string,
  exclude: readonly (string | null | undefined)[] = [],
): ShareTarget[] {
  const skip = new Set(exclude.filter((x): x is string => !!x));
  const byId = new Map<string, ShareTarget>();
  const friendById = new Map(friends.map((f) => [f.id, f]));
  const recent = [...dms]
    .filter((d) => !d.is_group && d.other_profile_id)
    .sort((a, b) => b.last_message_at.localeCompare(a.last_message_at));
  for (const d of recent) {
    const id = d.other_profile_id as string;
    if (skip.has(id) || byId.has(id)) continue;
    const f = friendById.get(id);
    byId.set(id, { id, name: f?.display_name || d.title || 'Player', username: f?.username ?? null, avatar_url: f?.avatar_url ?? d.avatar_url, recent: true });
  }
  const restFriends = [...friends].sort((a, b) => a.display_name.localeCompare(b.display_name));
  for (const f of restFriends) {
    if (skip.has(f.id) || byId.has(f.id)) continue;
    byId.set(f.id, { id: f.id, name: f.display_name || f.username, username: f.username, avatar_url: f.avatar_url, recent: false });
  }
  const q = query.trim().toLowerCase().replace(/^@/, '');
  const all = [...byId.values()];
  if (!q) return all;
  return all.filter((t) => t.name.toLowerCase().includes(q) || (t.username ?? '').toLowerCase().includes(q));
}

/** Adds or removes an id, keeping at most MAX_SHARE_RECIPIENTS. */
export function toggleRecipient(selected: readonly string[], id: string): string[] {
  if (selected.includes(id)) return selected.filter((x) => x !== id);
  if (selected.length >= MAX_SHARE_RECIPIENTS) return [...selected];
  return [...selected, id];
}

export function parseShareResults(raw: unknown): ShareResult[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((r): r is Record<string, unknown> => !!r && typeof r === 'object')
    .map((r) => ({
      recipient_id: String(r.recipient_id ?? ''),
      ok: r.ok === true,
      conversation_id: typeof r.conversation_id === 'string' ? r.conversation_id : null,
      error: typeof r.error === 'string' ? r.error : null,
      code: typeof r.code === 'string' ? r.code : null,
    }));
}

function names(list: readonly string[]): string {
  if (list.length === 1) return list[0];
  if (list.length === 2) return `${list[0]} and ${list[1]}`;
  return `${list[0]} and ${list.length - 1} others`;
}

/** One line for the toast after sending. */
export function shareSummary(results: readonly ShareResult[], nameOf: (id: string) => string): { text: string; tone: 'ok' | 'error' } {
  const sent = results.filter((r) => r.ok).map((r) => nameOf(r.recipient_id));
  const failed = results.filter((r) => !r.ok);
  if (failed.length === 0) return { text: sent.length ? `Sent to ${names(sent)}` : 'Nothing sent', tone: sent.length ? 'ok' : 'error' };
  const first = failed[0];
  const why = first.error ? `: ${first.error}` : '';
  const failedNames = names(failed.map((r) => nameOf(r.recipient_id)));
  if (sent.length === 0) return { text: `Couldn't send to ${failedNames}${failed.length === 1 ? why : ''}`, tone: 'error' };
  return { text: `Sent to ${names(sent)}. Couldn't send to ${failedNames}${failed.length === 1 ? why : ''}`, tone: 'error' };
}

/** Sends the clip in each player's DM. Throws only when nothing could be tried (e.g. clip gone). */
export async function sendClipToPlayers(clipId: string, recipientIds: readonly string[], note: string): Promise<ShareResult[]> {
  const { data, error } = await supabase.rpc('share_clip', {
    p_clip_id: clipId,
    p_recipient_ids: recipientIds,
    p_note: note.trim() ? note.trim().slice(0, MAX_SHARE_NOTE) : null,
  });
  if (error) throw error;
  return parseShareResults(data);
}
