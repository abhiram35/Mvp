import { searchGames } from '../../games/GameTagField';
import { clipGame, OTHER_GAME_ID, uploadFit, validateGameLabel } from '../logic';

jest.mock('../../../lib/supabase', () => ({ supabase: {}, errorMessage: () => 'x' }));

const GAMES = [
  { id: 'spider_man_2', name: "Marvel's Spider-Man 2", emoji: '🕷️' },
  { id: 'valorant', name: 'VALORANT', emoji: '🎯' },
  { id: 'cs2', name: 'Counter-Strike 2', emoji: '💣' },
  { id: 'gta_v', name: 'Grand Theft Auto V Online', emoji: '🚗' },
];

describe('searchGames', () => {
  it('finds a game from any word, case and punctuation ignored', () => {
    expect(searchGames(GAMES, 'spider').map((g) => g.id)).toEqual(['spider_man_2']);
    expect(searchGames(GAMES, 'SPIDER-man').map((g) => g.id)).toEqual(['spider_man_2']);
  });
  it('finds it written as one word too', () => {
    expect(searchGames(GAMES, 'spiderman').map((g) => g.id)).toEqual(['spider_man_2']);
  });
  it('puts names that start with the query first', () => {
    expect(searchGames(GAMES, 'c').map((g) => g.id)[0]).toBe('cs2');
  });
  it('shows everything for an empty query and nothing for an unknown game', () => {
    expect(searchGames(GAMES, '  ')).toHaveLength(4);
    expect(searchGames(GAMES, 'hollow knight')).toEqual([]);
  });
});

describe('clipGame', () => {
  const all = [...GAMES, { id: OTHER_GAME_ID, name: 'Other game', emoji: '🎮' }];
  const byId = (id: string | null | undefined) => all.find((g) => g.id === id);
  it('uses the catalogue game', () => {
    expect(clipGame({ game_id: 'valorant' }, byId)?.name).toBe('VALORANT');
  });
  it('shows the typed name for an unlisted game', () => {
    const g = clipGame({ game_id: OTHER_GAME_ID, game_label: 'Spider-Man Remastered' }, byId);
    expect(g?.name).toBe('Spider-Man Remastered');
    expect(g?.emoji).toBe('🎮');
  });
  it('shows no game for an untagged clip', () => {
    expect(clipGame({ game_id: OTHER_GAME_ID, game_label: null }, byId)).toBeUndefined();
    expect(clipGame({ game_id: null }, byId)).toBeUndefined();
  });
});

describe('validateGameLabel', () => {
  it('needs 2–40 characters', () => {
    expect(validateGameLabel('a')).not.toBeNull();
    expect(validateGameLabel('x'.repeat(41))).not.toBeNull();
    expect(validateGameLabel('  Hollow   Knight ')).toBeNull();
  });
});

describe('uploadFit (Reels-style feed)', () => {

  it('vertical and square fill the screen, landscape is shown whole', () => {
    expect(uploadFit({ width: 1080, height: 1920 })).toBe('cover');
    expect(uploadFit({ width: 1080, height: 1080 })).toBe('cover');
    expect(uploadFit({ width: 1920, height: 1080 })).toBe('contain');
    expect(uploadFit({})).toBe('cover');
  });
});
