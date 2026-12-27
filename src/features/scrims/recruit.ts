// Recruiting rules shared by the screens (no React, no network) — unit-tested.
// The server enforces the same rules (0044_team_openings.sql); these only drive the UI.
//
// One team per game: while you're on a team for a game, the app shows no Join / Apply / "Looking
// for a team" option for that game, only "Leave your team first". Other games are unaffected.
import { SCRIM_RULES } from './logic';
import type { ApplicationStatus, BoardOpening, FreeAgent, Team } from './types';

export const RECRUIT = {
  maxOpenings: 3,
  maxSpots: 6,
  maxApplications: 3,
  maxRoles: 3,
  noteMax: 200,
  listingDays: 14,
} as const;

export interface RoleOption {
  value: string;
  label: string;
}

/** In-game roles per game (mirrors gg_game_roles in 0044). */
export const GAME_ROLES: Record<string, readonly RoleOption[]> = {
  valorant: [
    { value: 'duelist', label: 'Duelist' },
    { value: 'initiator', label: 'Initiator' },
    { value: 'controller', label: 'Controller' },
    { value: 'sentinel', label: 'Sentinel' },
    { value: 'flex', label: 'Flex' },
  ],
  cs2: [
    { value: 'entry', label: 'Entry' },
    { value: 'awper', label: 'AWPer' },
    { value: 'rifler', label: 'Rifler' },
    { value: 'support', label: 'Support' },
    { value: 'lurker', label: 'Lurker' },
    { value: 'igl', label: 'IGL' },
  ],
};

const ANY: RoleOption = { value: 'any', label: 'Any role' };
const SUB: RoleOption = { value: 'sub', label: 'Sub' };

export function gameRoles(gameId: string | null | undefined): readonly RoleOption[] {
  return (gameId && GAME_ROLES[gameId]) || [];
}

/** Roles a captain can list a spot for: any role, the game's roles, a sub. */
export function openingRoleOptions(gameId: string | null | undefined): RoleOption[] {
  return [ANY, ...gameRoles(gameId), SUB];
}

/** Roles a player can say they play (up to 3). */
export function playerRoleOptions(gameId: string | null | undefined): RoleOption[] {
  return [ANY, ...gameRoles(gameId)];
}

export function roleLabel(role: string): string {
  if (role === 'any') return ANY.label;
  if (role === 'sub') return SUB.label;
  for (const list of Object.values(GAME_ROLES)) {
    const hit = list.find((r) => r.value === role);
    if (hit) return hit.label;
  }
  return role.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

/** "Duelist · Flex", "Any role". */
export function rolesLine(roles: readonly string[]): string {
  return roles.map(roleLabel).join(' · ');
}

/** Players still needed before the team can scrim (0 when ready). */
export function playersNeeded(members: number): number {
  return Math.max(0, SCRIM_RULES.minRoster - members);
}

/** "3/5 players · needs 2" or "6 players" once ready. */
export function rosterLine(members: number): string {
  const need = playersNeeded(members);
  if (need === 0) return `${members} player${members === 1 ? '' : 's'}`;
  return `${members}/${SCRIM_RULES.minRoster} players · needs ${need}`;
}

/** "2 spots", "1 spot". */
export function spotsLabel(n: number): string {
  return `${n} spot${n === 1 ? '' : 's'}`;
}

/** Most spots a new listing can ask for: room on the roster minus spots already listed. */
export function spotsAvailable(members: number, openListings: readonly { spots: number; filled: number }[]): number {
  const room = SCRIM_RULES.maxRoster - members;
  const listed = openListings.reduce((sum, o) => sum + Math.max(0, o.spots - o.filled), 0);
  return Math.max(0, Math.min(RECRUIT.maxSpots, room - listed));
}

/** Why a captain can't post another listing right now (null = they can). */
export function postOpeningProblem(members: number, openListings: readonly { spots: number; filled: number }[]): string | null {
  if (members >= SCRIM_RULES.maxRoster) return `Your roster is full (${SCRIM_RULES.maxRoster} players).`;
  if (openListings.length >= RECRUIT.maxOpenings) return `You can have ${RECRUIT.maxOpenings} open listings. Close one first.`;
  if (spotsAvailable(members, openListings) === 0) return 'Your open listings already cover every free spot.';
  return null;
}

interface Membership {
  role?: string;
  team: Pick<Team, 'id' | 'game_id' | 'tag'>;
}

/** The team I'm on for this game, other than `exceptTeamId` (null = I'm free to join one). */
export function teamForGame<T extends Membership>(myTeams: readonly T[], gameId: string, exceptTeamId?: string | null): T | null {
  return myTeams.find((m) => m.team.game_id === gameId && m.team.id !== exceptTeamId) ?? null;
}

/** "You're on [APX] for VALORANT. Leave it to join another team." */
export function leaveFirstText(tag: string, gameName: string | null | undefined, verb: 'join' | 'apply' | 'list' = 'join'): string {
  const what = verb === 'list' ? 'list yourself' : verb === 'apply' ? 'apply to another team' : 'join another team';
  return `You're on [${tag}]${gameName ? ` for ${gameName}` : ''}. Leave it to ${what}.`;
}

export type ApplyState =
  | { kind: 'apply' }
  | { kind: 'pending' }
  | { kind: 'declined' }
  | { kind: 'mine' }
  | { kind: 'on_team'; tag: string };

/** What the Apply area of a listing shows for me. */
export function applyState(opening: { team: Pick<BoardOpening['team'], 'id' | 'game_id'>; my_status: ApplicationStatus | null }, myTeams: readonly Membership[]): ApplyState {
  if (myTeams.some((m) => m.team.id === opening.team.id)) return { kind: 'mine' };
  const other = teamForGame(myTeams, opening.team.game_id);
  if (other) return { kind: 'on_team', tag: other.team.tag };
  if (opening.my_status === 'pending') return { kind: 'pending' };
  if (opening.my_status === 'declined') return { kind: 'declined' };
  return { kind: 'apply' };
}

export type InviteState = { kind: 'invite'; teamId: string; tag: string } | { kind: 'invited' } | { kind: 'me' } | { kind: 'none' };

/** What a "Looking for a team" card offers me: invite them to the team I captain for that game. */
export function inviteState(
  agent: Pick<FreeAgent, 'game_id' | 'is_me' | 'invited'>,
  myTeams: readonly (Membership & { members?: number })[],
): InviteState {
  if (agent.is_me) return { kind: 'me' };
  const mine = myTeams.find((m) => m.role === 'captain' && m.team.game_id === agent.game_id);
  if (!mine) return { kind: 'none' };
  if (agent.invited) return { kind: 'invited' };
  if (mine.members != null && mine.members >= SCRIM_RULES.maxRoster) return { kind: 'none' };
  return { kind: 'invite', teamId: mine.team.id, tag: mine.team.tag };
}

export const APPLICATION_LABELS: Record<ApplicationStatus, string> = {
  pending: 'Waiting for the captain',
  accepted: 'Accepted',
  declined: 'Not this time',
  withdrawn: 'Withdrawn',
  cancelled: 'Closed',
};

/** Validates the "Looking for a team" form; null = OK. */
export function freeAgentProblem(roles: readonly string[], note: string): string | null {
  if (roles.length === 0) return 'Pick at least one role.';
  if (roles.length > RECRUIT.maxRoles) return `Pick up to ${RECRUIT.maxRoles} roles.`;
  if (note.trim().length > RECRUIT.noteMax) return `Keep the note to ${RECRUIT.noteMax} characters.`;
  return null;
}

/** Toggle a role in a multi-pick of up to 3. 'any' and specific roles don't mix. */
export function toggleRole(current: readonly string[], role: string): string[] {
  if (current.includes(role)) return current.filter((r) => r !== role);
  if (role === 'any') return ['any'];
  const next = current.filter((r) => r !== 'any');
  if (next.length >= RECRUIT.maxRoles) return next;
  return [...next, role];
}

/** "Ends in 3 days" / "Ends today". */
export function listingEndsIn(expiresAt: string, now: number = Date.now()): string {
  const days = Math.floor((new Date(expiresAt).getTime() - now) / 86_400_000);
  if (days <= 0) return 'Ends today';
  return `Ends in ${days} day${days === 1 ? '' : 's'}`;
}

/** The server refused because MY team has fewer than 5 players (post / request / accept a scrim). */
export function isOwnShortRosterError(message: string): boolean {
  return /your team needs at least \d+ players/i.test(message);
}
