import { normaliseSuggestions, parseDismissed, suggestionReason, type FriendSuggestion } from '../suggestions';

jest.mock('../../../lib/supabase', () => ({ supabase: {}, errorMessage: () => 'x' }));
jest.mock('@react-native-async-storage/async-storage', () => ({ getItem: jest.fn(), setItem: jest.fn() }));

const profile = { id: 'u2', username: 'ace', display_name: 'Ace', region: 'india_south', languages: null };
const base: FriendSuggestion = {
  profile: { ...profile, languages: [] } as unknown as FriendSuggestion['profile'],
  games: ['valorant', 'bgmi'],
  mutual_friends: 0,
  shared_games: 0,
  teammate: false,
  chatted: false,
  same_region: false,
  same_language: false,
};
const names: Record<string, string> = { valorant: 'VALORANT', bgmi: 'BGMI' };
const nameOf = (id: string) => names[id];

describe('normaliseSuggestions', () => {
  it('reads plain, JSON and single-column rows and cleans the numbers', () => {
    const row = { profile, games: ['valorant', 3], mutual_friends: '2', shared_games: -1, teammate: true, chatted: 'yes' };
    const out = normaliseSuggestions([row, JSON.stringify(row), { suggest_friends: row }]);
    expect(out).toHaveLength(3);
    for (const s of out) {
      expect(s.profile.languages).toEqual([]);
      expect(s.games).toEqual(['valorant']);
      expect(s.mutual_friends).toBe(2);
      expect(s.shared_games).toBe(0);
      expect(s.teammate).toBe(true);
      expect(s.chatted).toBe(false);
    }
  });
  it('drops rows without a profile id or username', () => {
    expect(normaliseSuggestions([{ profile: { id: 'x' } }, { games: [] }, 'nope', null])).toEqual([]);
    expect(normaliseSuggestions(null)).toEqual([]);
  });
});

describe('suggestionReason', () => {
  it('prefers mutual friends, then team, chat, games, language, region', () => {
    expect(suggestionReason({ ...base, mutual_friends: 1, teammate: true }, nameOf)).toBe('1 mutual friend');
    expect(suggestionReason({ ...base, mutual_friends: 4 }, nameOf)).toBe('4 mutual friends');
    expect(suggestionReason({ ...base, teammate: true, chatted: true }, nameOf)).toBe('On your team');
    expect(suggestionReason({ ...base, chatted: true, shared_games: 2 }, nameOf)).toBe("You've chatted");
    expect(suggestionReason({ ...base, shared_games: 2 }, nameOf)).toBe('2 games in common');
    expect(suggestionReason({ ...base, shared_games: 1 }, nameOf)).toBe('Also plays VALORANT');
    expect(suggestionReason({ ...base, shared_games: 1, games: ['unknown'] }, nameOf)).toBe('1 game in common');
    expect(suggestionReason({ ...base, same_language: true, same_region: true }, nameOf)).toBe('Speaks your language');
    expect(suggestionReason({ ...base, same_region: true }, nameOf)).toMatch(/^Also in /);
    expect(suggestionReason(base, nameOf)).toBe('New on Vinq');
  });
});

describe('parseDismissed', () => {
  it('keeps string ids only and survives bad data', () => {
    expect(parseDismissed('["a", 1, "b"]')).toEqual(['a', 'b']);
    expect(parseDismissed('{"a":1}')).toEqual([]);
    expect(parseDismissed('not json')).toEqual([]);
    expect(parseDismissed(null)).toEqual([]);
  });
});
