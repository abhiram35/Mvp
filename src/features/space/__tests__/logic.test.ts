import type { Game } from '../../../lib/types';
import { countLabel, orderSpaceGames, pulseLine, spaceMoment } from '../logic';

const g = (id: string) => ({ id, name: id.toUpperCase() }) as Game;
const GAMES = [g('valorant'), g('cs2'), g('bgmi'), g('other'), g('minecraft')];

describe('space games', () => {
  it('playing now first, then ranked, then by when they were added', () => {
    const rows = [
      { game_id: 'minecraft', created_at: '2026-01-01' },
      { game_id: 'cs2', rank: 'Gold Nova', created_at: '2026-02-01' },
      { game_id: 'valorant', play_status: 'playing', created_at: '2026-03-01' },
      { game_id: 'bgmi', created_at: '2025-12-01' },
    ];
    expect(orderSpaceGames(rows, GAMES).map((x) => x.id)).toEqual(['valorant', 'cs2', 'bgmi', 'minecraft']);
  });
  it('skips unknown, hidden and repeated games', () => {
    const rows = [{ game_id: 'other' }, { game_id: 'nope' }, { game_id: 'cs2' }, { game_id: 'cs2' }];
    expect(orderSpaceGames(rows, GAMES).map((x) => x.id)).toEqual(['cs2']);
  });
});

describe('space words', () => {
  it('tonight from 5 pm to 4 am', () => {
    expect(spaceMoment(new Date(2026, 11, 27, 21, 0))).toBe('Tonight');
    expect(spaceMoment(new Date(2026, 11, 27, 2, 0))).toBe('Tonight');
    expect(spaceMoment(new Date(2026, 11, 27, 11, 0))).toBe('Today');
  });
  it('pulse line', () => {
    expect(pulseLine({ onNow: 4, lobbies: 1, scrims: 2, recruiting: 0 })).toBe('4 on now · 1 lobby open');
    expect(pulseLine({ onNow: 0, lobbies: 0, scrims: 2, recruiting: 3 })).toBe('2 scrims soon · 3 teams recruiting');
    expect(pulseLine({ onNow: null, lobbies: 0, scrims: 0, recruiting: 1 })).toBe('1 team recruiting');
    expect(pulseLine({ onNow: 0, lobbies: 0, scrims: 0, recruiting: 0 })).toMatch(/^Quiet/);
  });
  it('counts', () => {
    expect(countLabel(null)).toBe('–');
    expect(countLabel(0)).toBe('0');
    expect(countLabel(150)).toBe('99+');
  });
});

describe('short game names', () => {
  it('known shorts, short names as is, long ones cut', () => {
    const { shortGameName } = jest.requireActual('../logic') as typeof import('../logic');
    expect(shortGameName({ id: 'cs2', name: 'Counter-Strike 2' })).toBe('CS2');
    expect(shortGameName({ id: 'valorant', name: 'VALORANT' })).toBe('VALORANT');
    expect(shortGameName({ id: 'x', name: 'Black Myth: Wukong Deluxe' })).toBe('Black Myth: W…');
  });
});
