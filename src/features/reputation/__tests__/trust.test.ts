import { mainRankLabel, trustSummary } from '../trust';

describe('trustSummary', () => {
  it('shows a good-teammate percentage once enough teammates rated', () => {
    const s = trustSummary({ stats: { level: 4, ratings_received: 10, positive_ratings: 9 } });
    expect(s.score).toBe('90% good teammate');
    expect(s.tone).toBe('good');
    expect(s.level).toBe(4);
  });

  it('is neutral below the good threshold and never above 100%', () => {
    expect(trustSummary({ stats: { level: 2, ratings_received: 4, positive_ratings: 2 } })).toMatchObject({ score: '50% good teammate', tone: 'neutral' });
    expect(trustSummary({ stats: { level: 2, ratings_received: 3, positive_ratings: 9 } }).score).toBe('100% good teammate');
  });

  it('calls players with fewer than 3 ratings new', () => {
    expect(trustSummary({ stats: { level: 1, ratings_received: 2, positive_ratings: 2 } })).toMatchObject({ score: 'New player', tone: 'new' });
    expect(trustSummary({})).toMatchObject({ score: 'New player', tone: 'new', level: null });
  });

  it('falls back to "Rated by N" when the server sends no positive count', () => {
    const s = trustSummary({ reputation: { level: 3, ratings_received: 6, top_tags: ['chill'] } });
    expect(s.score).toBe('Rated by 6 teammates');
    expect(trustSummary({ reputation: { level: 3, ratings_received: 6, positive_ratings: 6, top_tags: [] } }).score).toBe('100% good teammate');
  });

  it('prefers full stats over the compact reputation', () => {
    const s = trustSummary({
      stats: { level: 7, ratings_received: 5, positive_ratings: 5 },
      reputation: { level: 1, ratings_received: 0, top_tags: [] },
    });
    expect(s.level).toBe(7);
  });

  it('formats rank, region and languages, capping languages at two', () => {
    const s = trustSummary({ rank: ' Diamond 2 ', region: 'europe', languages: ['English', 'Hindi', 'Tamil', 'Urdu'] });
    expect(s.rank).toBe('Diamond 2');
    expect(s.region).toBe('Europe');
    expect(s.languages).toEqual(['English', 'Hindi']);
    expect(s.moreLanguages).toBe(2);
    expect(s.a11y).toContain('rank Diamond 2');
    expect(s.a11y).toContain('speaks English, Hindi, Tamil, Urdu');
  });

  it('omits missing pieces', () => {
    const s = trustSummary({ rank: '  ', region: null, languages: [] });
    expect(s.rank).toBeNull();
    expect(s.region).toBeNull();
    expect(s.a11y).toBe('New player');
  });
});

describe('mainRankLabel', () => {
  const names: Record<string, string> = { valorant: 'VALORANT', bgmi: 'BGMI' };
  const nameOf = (id: string) => names[id];
  it('prefers the game being played, then the first ranked game', () => {
    const games = [
      { game_id: 'bgmi', rank: 'Ace', play_status: null },
      { game_id: 'valorant', rank: 'Diamond 2', play_status: 'playing' },
    ];
    expect(mainRankLabel(games, nameOf)).toBe('VALORANT · Diamond 2');
    expect(mainRankLabel([games[0]], nameOf)).toBe('BGMI · Ace');
  });
  it('is null without any rank', () => {
    expect(mainRankLabel([{ game_id: 'bgmi', rank: null }, { game_id: 'x', rank: ' ' }], nameOf)).toBeNull();
    expect(mainRankLabel([], nameOf)).toBeNull();
  });
});
