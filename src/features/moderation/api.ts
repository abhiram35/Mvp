// Moderator-only RPCs (list_reports, resolve_report, list_content_flags, resolve_content_flag, unban_user, get_beta_metrics) with friendly errors.
import { errorMessage, supabase } from '../../lib/supabase';
import type { BetaMetrics, ContentFlag, ContentFlagAction, ModerationAction, Report, ReportQueueItem, ReportTarget } from '../../lib/types';

export const REPORTS_PAGE_SIZE = 20;

export const REPORT_TARGET_LABELS: Record<ReportTarget, string> = {
  profile: 'Profile',
  message: 'Chat message',
  lfg_post: 'Lobby',
  community_post: 'Community post',
  community_reply: 'Community reply',
  clip: 'Clip',
  clip_comment: 'Clip comment',
};

/** Turns RPC errors into short copy a moderator can act on. */
export function moderationErrorMessage(err: unknown): string {
  const e = (err ?? {}) as { code?: string; message?: string };
  const msg = (e.message ?? '').toLowerCase();
  if (e.code === '42501' || msg.includes('moderator') || msg.includes('not allowed') || msg.includes('permission')) {
    return 'Only moderators can do this.';
  }
  if (msg.includes('network') || msg.includes('fetch') || msg.includes('timeout')) {
    return 'Check your connection and try again.';
  }
  if (e.code === 'P0002' || msg.includes('not found')) return 'That report no longer exists. Pull to refresh.';
  if (msg.includes('ban_days') || msg.includes('between 1 and 365')) return 'Ban length must be 1 to 365 days.';
  return errorMessage(err);
}

function fail(err: unknown): never {
  throw new Error(moderationErrorMessage(err));
}

/** Newest first. */
export async function listReports(status: Report['status'], offset = 0, limit = REPORTS_PAGE_SIZE): Promise<ReportQueueItem[]> {
  const { data, error } = await supabase.rpc('list_reports', { p_status: status, p_limit: limit, p_offset: offset });
  if (error) fail(error);
  return Array.isArray(data) ? (data as ReportQueueItem[]) : [];
}

export async function resolveReport(reportId: string, action: ModerationAction, banDays?: number): Promise<void> {
  const { error } = await supabase.rpc('resolve_report', {
    p_report_id: reportId,
    p_action: action,
    p_ban_days: action === 'ban_user' ? (banDays ?? 1) : null,
  });
  if (error) fail(error);
}

export async function unbanUser(profileId: string): Promise<void> {
  const { error } = await supabase.rpc('unban_user', { p_profile_id: profileId });
  if (error) fail(error);
}

export async function getBetaMetrics(days = 14): Promise<BetaMetrics> {
  const { data, error } = await supabase.rpc('get_beta_metrics', { p_days: days });
  if (error) fail(error);
  const row = (Array.isArray(data) ? data[0] : data) as BetaMetrics | null | undefined;
  if (!row) throw new Error('No stats yet.');
  return { ...row, daily_active: Array.isArray(row.daily_active) ? row.daily_active : [] };
}

// ── Flagged text (automatic filter) ─────────────────────────────────────────

export const FLAGS_PAGE_SIZE = 20;

export const FLAG_ACTION_LABELS: Record<ContentFlagAction, string> = {
  dismiss: 'Dismiss',
  warn: 'Warn',
  ban_1d: 'Ban 1 day',
  ban_7d: 'Ban 7 days',
};

const str = (v: unknown, fallback = '') => (typeof v === 'string' ? v : fallback);
const count = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.max(0, Math.round(n)) : 0;
};

/** One list_content_flags row (`setof jsonb`: an object or a JSON string), or null when unusable. */
export function normaliseContentFlag(raw: unknown): ContentFlag | null {
  let v: unknown = raw;
  if (typeof v === 'string') {
    try {
      v = JSON.parse(v) as unknown;
    } catch {
      return null;
    }
  }
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const r = v as Record<string, unknown>;
  if (typeof r.id !== 'string' || typeof r.profile_id !== 'string') return null;
  const username = str(r.username);
  return {
    id: r.id,
    profile_id: r.profile_id,
    username,
    display_name: str(r.display_name) || username || 'Player',
    source: str(r.source, 'text'),
    category: str(r.category, 'flagged'),
    excerpt: str(r.excerpt),
    status: str(r.status, 'open'),
    created_at: str(r.created_at, new Date().toISOString()),
    flags_total: count(r.flags_total),
    flags_30d: count(r.flags_30d),
  };
}

/** Newest first. */
export async function listContentFlags(status = 'open', offset = 0, limit = FLAGS_PAGE_SIZE): Promise<ContentFlag[]> {
  const { data, error } = await supabase.rpc('list_content_flags', { p_status: status, p_limit: limit, p_offset: offset });
  if (error) fail(error);
  const rows: unknown[] = Array.isArray(data) ? data : data == null ? [] : [data];
  return rows.map(normaliseContentFlag).filter((f): f is ContentFlag => f !== null);
}

export async function resolveContentFlag(flagId: string, action: ContentFlagAction): Promise<void> {
  const { error } = await supabase.rpc('resolve_content_flag', { p_flag_id: flagId, p_action: action });
  if (error) fail(error);
}

/** What set_content_sensitive calls a reported item; null for things that can't be covered. */
export function sensitiveKind(target: ReportTarget): 'clip' | 'post' | 'reply' | null {
  if (target === 'clip') return 'clip';
  if (target === 'community_post') return 'post';
  return target === 'community_reply' ? 'reply' : null;
}

/** Moderators: cover an item for adults and hide it from under-18s. The reason goes to the audit log. */
export async function setContentSensitive(kind: 'clip' | 'post' | 'reply', id: string, reason: string): Promise<void> {
  const { error } = await supabase.rpc('set_content_sensitive', { p_kind: kind, p_id: id, p_sensitive: true, p_reason: reason });
  if (error) throw new Error(errorMessage(error));
}
