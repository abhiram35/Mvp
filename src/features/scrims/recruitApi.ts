// Recruiting reads and writes (0044_team_openings.sql). Lists come from security-definer RPCs that
// apply blocks and the under-18 rule; writes are RPCs that enforce one team per game.
import { errorMessage, supabase } from '../../lib/supabase';
import type { BoardOpening, FreeAgent, MyApplication, MyFreeAgentPost, TeamApplication, TeamOpening } from './types';

export const RECRUITING_OFF = 'Recruiting is still being switched on. Try again in a little while.';

/** The database doesn't have 0044 yet (function or table missing). */
function isMissing(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  return ['PGRST202', 'PGRST205', '42P01', '42883'].includes(error.code ?? '') || /could not find the (function|table)/i.test(error.message ?? '');
}

async function rpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw new Error(isMissing(error) ? RECRUITING_OFF : errorMessage(error));
  return data as T;
}

const noteOrNull = (s: string | null | undefined) => (s && s.trim() ? s.trim() : null);

// ── Board ───────────────────────────────────────────────────────────────────
export const fetchOpenings = (gameId: string | null, role: string | null, server: string | null) =>
  rpc<BoardOpening[]>('list_team_openings', { p_game_id: gameId, p_role: role, p_server: server, p_limit: 60 }).then((r) => r ?? []);

export const fetchFreeAgents = (gameId: string | null, role: string | null, server: string | null) =>
  rpc<FreeAgent[]>('list_free_agents', { p_game_id: gameId, p_role: role, p_server: server, p_limit: 60 }).then((r) => r ?? []);

// ── A team's listings and applications (team page) ──────────────────────────
/** Live listings of one team. Empty when recruiting isn't on yet. */
export async function fetchTeamOpenings(teamId: string): Promise<TeamOpening[]> {
  const { data, error } = await supabase
    .from('team_openings')
    .select('*')
    .eq('team_id', teamId)
    .eq('status', 'open')
    .gt('expires_at', new Date().toISOString())
    .order('created_at', { ascending: true });
  if (error) {
    if (isMissing(error)) return [];
    throw error;
  }
  return (data ?? []) as TeamOpening[];
}

/** One listing with its team (apply screen). */
export async function fetchOpening(id: string): Promise<(TeamOpening & { team: BoardOpening['team'] | null }) | null> {
  const { data, error } = await supabase
    .from('team_openings')
    .select('*, team:teams(id, game_id, name, tag, region, servers, captain_id)')
    .eq('id', id)
    .maybeSingle();
  if (error) throw new Error(isMissing(error) ? RECRUITING_OFF : errorMessage(error));
  return (data as (TeamOpening & { team: BoardOpening['team'] | null }) | null) ?? null;
}

/** Captain only: open applications to the team. Empty when recruiting isn't on yet. */
export async function fetchTeamApplications(teamId: string): Promise<TeamApplication[]> {
  const { data, error } = await supabase.rpc('list_team_applications', { p_team_id: teamId });
  if (error) {
    if (isMissing(error)) return [];
    throw new Error(errorMessage(error));
  }
  return (data ?? []) as TeamApplication[];
}

// ── Mine ────────────────────────────────────────────────────────────────────
/** My open applications (any game), newest first. */
export async function fetchMyApplications(myId: string): Promise<MyApplication[]> {
  const { data, error } = await supabase
    .from('team_applications')
    .select('id, team_id, opening_id, message, status, created_at, team:teams(id, game_id, name, tag, region), opening:team_openings(role)')
    .eq('profile_id', myId)
    .eq('status', 'pending')
    .order('created_at', { ascending: false });
  if (error) {
    if (isMissing(error)) return [];
    throw error;
  }
  return (data ?? []) as unknown as MyApplication[];
}

/** My "Looking for a team" posts (one per game). */
export async function fetchMyFreeAgentPosts(myId: string): Promise<MyFreeAgentPost[]> {
  const { data, error } = await supabase
    .from('free_agents')
    .select('game_id, roles, servers, mic, note, status, bumped_at, expires_at')
    .eq('profile_id', myId);
  if (error) {
    if (isMissing(error)) return [];
    throw error;
  }
  return (data ?? []) as MyFreeAgentPost[];
}

/** Which of these players are already on a team for the game (to hide Invite). */
export async function fetchPlayersOnTeams(gameId: string, profileIds: string[]): Promise<Set<string>> {
  if (profileIds.length === 0) return new Set();
  const { data, error } = await supabase.from('team_members').select('profile_id').eq('game_id', gameId).in('profile_id', profileIds);
  if (error) return new Set();
  return new Set(((data ?? []) as { profile_id: string }[]).map((r) => r.profile_id));
}

// ── Writes ──────────────────────────────────────────────────────────────────
export const postTeamOpening = (p: { teamId: string; role: string; spots: number; mic: boolean; note: string | null }) =>
  rpc<string>('post_team_opening', { p_team_id: p.teamId, p_role: p.role, p_spots: p.spots, p_mic: p.mic, p_note: noteOrNull(p.note) });
export const closeTeamOpening = (openingId: string) => rpc<void>('close_team_opening', { p_opening_id: openingId });
export const bumpTeamOpening = (openingId: string) => rpc<void>('bump_team_opening', { p_opening_id: openingId });

export const applyToOpening = (openingId: string, message: string | null) =>
  rpc<string>('apply_to_opening', { p_opening_id: openingId, p_message: noteOrNull(message) });
export const withdrawApplication = (applicationId: string) => rpc<void>('withdraw_team_application', { p_application_id: applicationId });
export const respondApplication = (applicationId: string, accept: boolean) =>
  rpc<void>('respond_team_application', { p_application_id: applicationId, p_accept: accept });

export const postFreeAgent = (p: { gameId: string; roles: string[]; servers: string[]; mic: boolean; note: string | null }) =>
  rpc<void>('post_free_agent', { p_game_id: p.gameId, p_roles: p.roles, p_servers: p.servers, p_mic: p.mic, p_note: noteOrNull(p.note) });
export const closeFreeAgent = (gameId: string) => rpc<void>('close_free_agent', { p_game_id: gameId });

/** Players on a team's roster (a cheap count). */
export async function fetchTeamSize(teamId: string): Promise<number> {
  const { count, error } = await supabase.from('team_members').select('team_id', { count: 'exact', head: true }).eq('team_id', teamId);
  if (error) throw error;
  return count ?? 0;
}
