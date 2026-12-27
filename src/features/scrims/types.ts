// Scrims (Phase 1). Mirrors supabase/migrations/0014_scrims.sql — see docs/SCRIMS.md.
import type { MemberProfile } from '../chat/useConversation';
import type { Region } from '../../lib/types';

export type ScrimFormat = 'bo1' | 'bo3' | 'bo5';
export type ScrimStatus = 'open' | 'booked' | 'completed' | 'disputed' | 'cancelled' | 'no_show';
export type TeamRole = 'captain' | 'player' | 'sub';
export type RequestStatus = 'pending' | 'accepted' | 'declined' | 'withdrawn';
export type InviteStatus = 'pending' | 'accepted' | 'declined' | 'cancelled';

/** table: teams */
export interface Team {
  id: string;
  game_id: string;
  name: string;
  tag: string;
  region: Region;
  captain_id: string;
  created_at: string;
  /** 0038: servers the team can play on (in the captain's order). */
  servers?: string[];
}

/** table: team_members (with the member's profile embedded) */
export interface TeamMember {
  team_id: string;
  profile_id: string;
  game_id: string;
  role: TeamRole;
  joined_at: string;
  profile: MemberProfile | null;
}

/** table: team_invites (with the team embedded) */
export interface TeamInvite {
  id: string;
  team_id: string;
  profile_id: string;
  invited_by: string | null;
  status: InviteStatus;
  created_at: string;
  team: Team | null;
}

/** table: scrims (host / opponent teams embedded) */
export interface Scrim {
  id: string;
  game_id: string;
  /** null once the host team was disbanded (old scrims keep their row). */
  host_team_id: string | null;
  opponent_team_id: string | null;
  region: Region;
  scheduled_at: string;
  format: ScrimFormat;
  rank_min: string | null;
  rank_max: string | null;
  notes: string | null;
  status: ScrimStatus;
  host_checked_in_at: string | null;
  opp_checked_in_at: string | null;
  host_score: number | null;
  opp_score: number | null;
  no_show_team_id: string | null;
  cancelled_by_team_id: string | null;
  late_cancel: boolean;
  conversation_id: string | null;
  /** 0015: both teams agreed it may be streamed (host opts in before any request). */
  stream_allowed?: boolean;
  /** 0015: YouTube / Twitch link added by a captain once booked. */
  stream_url?: string | null;
  /** 0015: featured at the top of the board by a moderator. */
  featured_at?: string | null;
  /** 0034: a direct challenge: only this team can take the slot. */
  challenged_team_id?: string | null;
  /** 0038: the game server it's played on (null = not set yet). */
  server?: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  host: Team | null;
  opponent: Team | null;
}

/** table: scrim_requests (requesting team embedded) */
export interface ScrimRequest {
  id: string;
  scrim_id: string;
  team_id: string;
  message: string | null;
  status: RequestStatus;
  created_by: string;
  created_at: string;
  team: Team | null;
}

/** table: scrim_reports */
export interface ScrimReport {
  scrim_id: string;
  team_id: string;
  host_score: number;
  opp_score: number;
  screenshot_url: string | null;
  reported_by: string | null;
  created_at: string;
}

/** get_scrim_ladder() row */
export interface LadderRow {
  rank: number;
  team_id: string;
  name: string;
  tag: string;
  region: Region;
  played: number;
  wins: number;
  losses: number;
  no_shows: number;
  late_cancels: number;
  points: number;
  /** Position among teams with 3+ counted scrims (null below that). */
  eligible_rank: number | null;
  /** In the top 8 eligible teams. */
  qualified: boolean;
}

/** get_team_stats() */
export interface TeamStats {
  played: number;
  wins: number;
  losses: number;
  no_shows: number;
  late_cancels: number;
  reliability: number | null;
}

// ── Recruiting (0044_team_openings.sql) ─────────────────────────────────────
export type OpeningStatus = 'open' | 'filled' | 'closed';
export type ApplicationStatus = 'pending' | 'accepted' | 'declined' | 'withdrawn' | 'cancelled';

/** The few profile fields the recruiting lists carry. */
export interface RecruitProfile {
  id: string;
  username: string | null;
  display_name: string | null;
  avatar_url: string | null;
  region: Region | null;
}

/** table: team_openings (a captain's "we need players" listing) */
export interface TeamOpening {
  id: string;
  team_id: string;
  /** 'any', 'sub' or one of the game's roles (GAME_ROLES). */
  role: string;
  spots: number;
  filled: number;
  mic: boolean;
  note: string | null;
  status: OpeningStatus;
  created_at: string;
  bumped_at: string;
  expires_at: string;
}

/** list_team_openings() row: a live listing with its team. */
export interface BoardOpening extends Omit<TeamOpening, 'team_id' | 'status'> {
  team: Pick<Team, 'id' | 'game_id' | 'name' | 'tag' | 'region' | 'servers' | 'captain_id'>;
  /** Players on the roster now. */
  members: number;
  /** Never more than the room left on the roster. */
  spots_left: number;
  applicants: number;
  /** My latest application to this team, if any. */
  my_status: ApplicationStatus | null;
}

/** list_free_agents() row: a "Looking for a team" post. */
export interface FreeAgent {
  game_id: string;
  roles: string[];
  servers: string[];
  mic: boolean;
  note: string | null;
  created_at: string;
  bumped_at: string;
  expires_at: string;
  is_me: boolean;
  /** A team I captain has invited them (pending). */
  invited: boolean;
  profile: RecruitProfile;
}

/** My own post, read directly (free_agents: own rows only). */
export interface MyFreeAgentPost {
  game_id: string;
  roles: string[];
  servers: string[];
  mic: boolean;
  note: string | null;
  status: 'open' | 'closed';
  bumped_at: string;
  expires_at: string;
}

/** list_team_applications() row (captain only). */
export interface TeamApplication {
  id: string;
  opening_id: string;
  team_id: string;
  profile_id: string;
  message: string | null;
  status: ApplicationStatus;
  created_at: string;
  role: string;
  profile: RecruitProfile;
}

/** My applications, read directly with the team and the listing's role. */
export interface MyApplication {
  id: string;
  team_id: string;
  opening_id: string;
  message: string | null;
  status: ApplicationStatus;
  created_at: string;
  team: Pick<Team, 'id' | 'game_id' | 'name' | 'tag' | 'region'> | null;
  opening: Pick<TeamOpening, 'role'> | null;
}
