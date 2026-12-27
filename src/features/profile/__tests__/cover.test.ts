import { coverGameId } from '../cover';

describe('profile cover game', () => {
  it('prefers the game being played, then a ranked game, then the first', () => {
    expect(coverGameId([{ game_id: 'a' }, { game_id: 'b', rank: 'Gold' }, { game_id: 'c', play_status: 'playing' }])).toBe('c');
    expect(coverGameId([{ game_id: 'a', rank: ' ' }, { game_id: 'b', rank: 'Gold' }])).toBe('b');
    expect(coverGameId([{ game_id: 'a' }, { game_id: 'b' }])).toBe('a');
    expect(coverGameId([])).toBeNull();
  });
});
