import {
  applyState,
  freeAgentProblem,
  inviteState,
  isOwnShortRosterError,
  leaveFirstText,
  listingEndsIn,
  openingRoleOptions,
  playerRoleOptions,
  playersNeeded,
  postOpeningProblem,
  roleLabel,
  rolesLine,
  rosterLine,
  spotsAvailable,
  spotsLabel,
  teamForGame,
  toggleRole,
} from '../recruit';

const team = (id: string, game_id: string, tag: string) => ({ id, game_id, tag });
const apex = { role: 'captain', team: team('t-apx', 'valorant', 'APX') };
const crest = { role: 'player', team: team('t-crs', 'cs2', 'CRS') };
const opening = (teamId: string, game: string, my_status: 'pending' | 'declined' | null = null) => ({
  team: { id: teamId, game_id: game, name: 'Team', tag: 'TM', region: 'india_south' as const, servers: [], captain_id: 'c' },
  my_status,
});

describe('roles', () => {
  it('lists the game roles with any role first and a sub last for listings', () => {
    const v = openingRoleOptions('valorant').map((r) => r.value);
    expect(v[0]).toBe('any');
    expect(v[v.length - 1]).toBe('sub');
    expect(v).toContain('duelist');
    expect(openingRoleOptions('cs2').map((r) => r.value)).toContain('awper');
  });
  it('players pick from any role and the game roles (no sub)', () => {
    expect(playerRoleOptions('cs2').map((r) => r.value)).toEqual(['any', 'entry', 'awper', 'rifler', 'support', 'lurker', 'igl']);
    expect(playerRoleOptions('unknown')).toEqual([{ value: 'any', label: 'Any role' }]);
  });
  it('labels roles', () => {
    expect(roleLabel('awper')).toBe('AWPer');
    expect(roleLabel('igl')).toBe('IGL');
    expect(roleLabel('any')).toBe('Any role');
    expect(roleLabel('sub')).toBe('Sub');
    expect(roleLabel('some_role')).toBe('Some Role');
    expect(rolesLine(['duelist', 'flex'])).toBe('Duelist · Flex');
  });
  it('toggles up to 3 roles; any role stands alone', () => {
    expect(toggleRole([], 'duelist')).toEqual(['duelist']);
    expect(toggleRole(['duelist'], 'duelist')).toEqual([]);
    expect(toggleRole(['duelist', 'flex', 'sentinel'], 'controller')).toEqual(['duelist', 'flex', 'sentinel']);
    expect(toggleRole(['duelist', 'flex'], 'any')).toEqual(['any']);
    expect(toggleRole(['any'], 'flex')).toEqual(['flex']);
  });
});

describe('roster', () => {
  it('counts players needed to scrim', () => {
    expect(playersNeeded(3)).toBe(2);
    expect(playersNeeded(5)).toBe(0);
    expect(playersNeeded(7)).toBe(0);
    expect(rosterLine(3)).toBe('3/5 players · needs 2');
    expect(rosterLine(1)).toBe('1/5 players · needs 4');
    expect(rosterLine(6)).toBe('6 players');
    expect(spotsLabel(1)).toBe('1 spot');
    expect(spotsLabel(2)).toBe('2 spots');
  });
  it('never lists more spots than the roster has room for', () => {
    expect(spotsAvailable(3, [])).toBe(4);
    expect(spotsAvailable(3, [{ spots: 2, filled: 0 }])).toBe(2);
    expect(spotsAvailable(3, [{ spots: 2, filled: 1 }])).toBe(3);
    expect(spotsAvailable(1, [])).toBe(6);
    expect(spotsAvailable(7, [])).toBe(0);
  });
  it("explains why a captain can't post another listing", () => {
    expect(postOpeningProblem(3, [])).toBeNull();
    expect(postOpeningProblem(7, [])).toMatch(/roster is full/);
    expect(postOpeningProblem(1, [{ spots: 1, filled: 0 }, { spots: 1, filled: 0 }, { spots: 1, filled: 0 }])).toMatch(/3 open listings/);
    expect(postOpeningProblem(5, [{ spots: 2, filled: 0 }])).toMatch(/already cover/);
  });
});

describe('one team per game', () => {
  it('finds the team I am on for a game', () => {
    expect(teamForGame([apex, crest], 'valorant')?.team.tag).toBe('APX');
    expect(teamForGame([apex, crest], 'valorant', 't-apx')).toBeNull();
    expect(teamForGame([crest], 'valorant')).toBeNull();
  });
  it('on a team for the game: no Apply, only "leave first"', () => {
    expect(applyState(opening('t-other', 'valorant'), [apex])).toEqual({ kind: 'on_team', tag: 'APX' });
  });
  it("a team in another game doesn't stop me applying", () => {
    expect(applyState(opening('t-other', 'valorant'), [crest])).toEqual({ kind: 'apply' });
  });
  it('my own team, pending and declined applications', () => {
    expect(applyState(opening('t-apx', 'valorant'), [apex])).toEqual({ kind: 'mine' });
    expect(applyState(opening('t-other', 'valorant', 'pending'), [])).toEqual({ kind: 'pending' });
    expect(applyState(opening('t-other', 'valorant', 'declined'), [])).toEqual({ kind: 'declined' });
  });
  it('says what to do', () => {
    expect(leaveFirstText('APX', 'VALORANT')).toBe("You're on [APX] for VALORANT. Leave it to join another team.");
    expect(leaveFirstText('APX', 'VALORANT', 'apply')).toBe("You're on [APX] for VALORANT. Leave it to apply to another team.");
    expect(leaveFirstText('APX', null, 'list')).toBe("You're on [APX]. Leave it to list yourself.");
  });
});

describe('inviting players who are looking for a team', () => {
  const agent = { game_id: 'valorant', is_me: false, invited: false };
  it('captains of a team in that game can invite', () => {
    expect(inviteState(agent, [apex])).toEqual({ kind: 'invite', teamId: 't-apx', tag: 'APX' });
  });
  it('not a captain there, my own post, already invited, full roster', () => {
    expect(inviteState(agent, [crest])).toEqual({ kind: 'none' });
    expect(inviteState(agent, [{ ...apex, role: 'player' }])).toEqual({ kind: 'none' });
    expect(inviteState({ ...agent, is_me: true }, [apex])).toEqual({ kind: 'me' });
    expect(inviteState({ ...agent, invited: true }, [apex])).toEqual({ kind: 'invited' });
    expect(inviteState(agent, [{ ...apex, members: 7 }])).toEqual({ kind: 'none' });
  });
});

describe('forms and dates', () => {
  it('checks the looking-for-a-team form', () => {
    expect(freeAgentProblem([], '')).toMatch(/at least one/);
    expect(freeAgentProblem(['a', 'b', 'c', 'd'], '')).toMatch(/up to 3/);
    expect(freeAgentProblem(['flex'], 'x'.repeat(201))).toMatch(/200/);
    expect(freeAgentProblem(['flex'], 'ok')).toBeNull();
  });
  it('says when a listing ends', () => {
    const now = Date.parse('2026-12-27T12:00:00Z');
    expect(listingEndsIn('2027-01-10T12:00:00Z', now)).toBe('Ends in 14 days');
    expect(listingEndsIn('2026-12-28T13:00:00Z', now)).toBe('Ends in 1 day');
    expect(listingEndsIn('2026-12-27T20:00:00Z', now)).toBe('Ends today');
  });
});

describe('short roster errors', () => {
  it('spots the server refusing my team for having fewer than 5', () => {
    expect(isOwnShortRosterError('Your team needs at least 5 players to post a scrim')).toBe(true);
    expect(isOwnShortRosterError('Your team needs at least 5 players to accept')).toBe(true);
    expect(isOwnShortRosterError('Dune Riders needs 5 players before it can take challenges')).toBe(false);
    expect(isOwnShortRosterError('Bolt no longer has 5 players')).toBe(false);
  });
});
