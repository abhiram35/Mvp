import { defaultServers, fitsServers, gameServers, serverLabel, serverOptions, serversLine } from '../servers';

describe('game servers', () => {
  it('match the server list in 0038 (gg_game_servers)', () => {
    expect(gameServers('valorant').map((s) => s.id)).toEqual(['mumbai', 'singapore', 'hong_kong', 'tokyo', 'sydney', 'bahrain']);
    expect(gameServers('cs2').map((s) => s.id)).toEqual(['mumbai', 'chennai', 'singapore', 'dubai', 'hong_kong', 'tokyo', 'sydney', 'frankfurt']);
    expect(gameServers('bgmi')).toEqual([]);
  });
  it('labels and lines', () => {
    expect(serverLabel('hong_kong')).toBe('Hong Kong');
    expect(serverLabel(null)).toBeNull();
    expect(serversLine(['mumbai', 'singapore'])).toBe('Mumbai · Singapore');
    expect(serversLine([])).toBeNull();
  });
  it('ping hints are for players in India only', () => {
    expect(serverOptions('valorant', 'india_south')[0]).toEqual({ value: 'mumbai', label: 'Mumbai', description: 'Lowest ping from India' });
    expect(serverOptions('valorant', 'india_south')[1].description).toBe('Playable from India');
    expect(serverOptions('valorant', 'europe')[0].description).toBeUndefined();
  });
});

describe('defaults and the board filter', () => {
  it('India teams start on Mumbai + Singapore (CS2 also Chennai)', () => {
    expect(defaultServers('valorant', 'india_north')).toEqual(['mumbai', 'singapore']);
    expect(defaultServers('cs2', 'india_west')).toEqual(['mumbai', 'chennai', 'singapore']);
    expect(defaultServers('valorant', 'middle_east')).toEqual(['bahrain', 'mumbai']);
    expect(defaultServers('valorant', 'north_america')).toEqual([]);
  });
  it('a scrim fits my servers, or has none set yet', () => {
    const mine = new Set(['mumbai', 'singapore']);
    expect(fitsServers('singapore', mine)).toBe(true);
    expect(fitsServers('tokyo', mine)).toBe(false);
    expect(fitsServers(null, mine)).toBe(true);
    expect(fitsServers('tokyo', new Set())).toBe(true);
  });
});
