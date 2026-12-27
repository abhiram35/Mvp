import { ladderTopRule, LADDER_TOP_OPTIONS } from '../../tournaments/logic';
import { AREA_OPTIONS, areaLabel, boardCounts, boardCountsLabel, challengerTeams, LADDER, LADDER_RULES_TEXT, ladderPoints, regionArea, regionForArea, sameArea, scrimsToQualify } from '../logic';

describe('ladder points (same formula as get_scrim_ladder)', () => {
  it('win 3, loss 1, no-show −3, late cancel −1', () => {
    expect(ladderPoints({ wins: 3, losses: 0, no_shows: 0, late_cancels: 0 })).toBe(9);
    expect(ladderPoints({ wins: 1, losses: 3, no_shows: 0, late_cancels: 0 })).toBe(6);
    expect(ladderPoints({ wins: 0, losses: 1, no_shows: 1, late_cancels: 0 })).toBe(-2);
    expect(ladderPoints({ wins: 2, losses: 1, no_shows: 0, late_cancels: 2 })).toBe(5);
  });
  it('the rules text names every number players see', () => {
    expect(LADDER_RULES_TEXT).toContain(`Win ${LADDER.win}`);
    expect(LADDER_RULES_TEXT).toContain(`No-show ${LADDER.noShow}`);
    expect(LADDER_RULES_TEXT).toContain(`Top ${LADDER.qualifyTop}`);
  });
  it('says how many scrims are left to qualify', () => {
    expect(scrimsToQualify(0)).toBe('3 more scrims to qualify');
    expect(scrimsToQualify(2)).toBe('1 more scrim to qualify');
    expect(scrimsToQualify(3)).toBeNull();
    expect(scrimsToQualify(9)).toBeNull();
  });
});

describe('board counts', () => {
  it('counts open scrims and the different teams that posted them', () => {
    const c = boardCounts([{ host_team_id: 'a' }, { host_team_id: 'a' }, { host_team_id: 'b' }, { host_team_id: null }]);
    expect(c).toEqual({ scrims: 4, teams: 2 });
    expect(boardCountsLabel(c)).toBe('2 teams posted 4 open scrims');
  });
  it('reads naturally for one and none', () => {
    expect(boardCountsLabel({ scrims: 1, teams: 1 })).toBe('1 team posted 1 open scrim');
    expect(boardCountsLabel({ scrims: 0, teams: 0 })).toBe('No open scrims right now');
  });
});

describe('who can challenge', () => {
  const mine = [
    { id: 'v1', game_id: 'valorant' },
    { id: 'c1', game_id: 'cs2' },
  ];
  it('only my teams in the same game, never the target itself', () => {
    expect(challengerTeams(mine, { id: 'x', game_id: 'valorant' }).map((t) => t.id)).toEqual(['v1']);
    expect(challengerTeams(mine, { id: 'v1', game_id: 'valorant' })).toEqual([]);
    expect(challengerTeams(mine, { id: 'x', game_id: 'bgmi' })).toEqual([]);
  });
});

describe('ladder tournaments', () => {
  it('offers any team plus the sizes the server accepts', () => {
    expect(LADDER_TOP_OPTIONS.map((o) => o.value)).toEqual([null, 4, 8, 16, 32]);
  });
  it('explains the qualifier rule, or nothing for open tournaments', () => {
    expect(ladderTopRule(8, 'VALORANT')).toContain('top 8 teams on the VALORANT scrim ladder');
    expect(ladderTopRule(null, 'VALORANT')).toBeNull();
  });
});

describe('country-level areas', () => {
  it('every India region is "India"; others keep their name', () => {
    expect(areaLabel('india_south')).toBe('India');
    expect(areaLabel('india_north')).toBe('India');
    expect(areaLabel('southeast_asia')).toBe('Southeast Asia');
    expect(regionArea(null)).toBeNull();
  });
  it('India regions match each other, not other areas', () => {
    expect(sameArea('india_north', 'india_west')).toBe(true);
    expect(sameArea('india_north', 'south_asia')).toBe(false);
    expect(sameArea(null, 'india_north')).toBe(false);
  });
  it('picking India keeps an existing India region, else the player\u2019s, else North', () => {
    expect(regionForArea('india', 'india_east')).toBe('india_east');
    expect(regionForArea('india', 'europe', 'india_south')).toBe('india_south');
    expect(regionForArea('india')).toBe('india_north');
    expect(regionForArea('europe', 'india_east')).toBe('europe');
  });
  it('offers one India option, no sub-regions', () => {
    expect(AREA_OPTIONS.filter((o) => o.label.startsWith('India'))).toHaveLength(1);
  });
});
