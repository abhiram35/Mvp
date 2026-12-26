import { markSeen, parseSeen, rotateMatches, SEEN_CAP } from '../rotation';

const m = (id: string) => ({ profile: { id } });
const ids = (list: { profile: { id: string } }[]) => list.map((x) => x.profile.id);

describe('rotateMatches', () => {
  it('keeps the server order when nobody was seen', () => {
    expect(ids(rotateMatches([m('a'), m('b'), m('c')], []))).toEqual(['a', 'b', 'c']);
  });

  it('puts players not seen yet first, in best-match order', () => {
    expect(ids(rotateMatches([m('a'), m('b'), m('c'), m('d')], ['a', 'c']))).toEqual(['b', 'd', 'a', 'c']);
  });

  it('repeats only once everyone was seen, oldest-shown first and the last one shown last', () => {
    expect(ids(rotateMatches([m('a'), m('b'), m('c')], ['b', 'c', 'a']))).toEqual(['b', 'c', 'a']);
  });

  it('ignores seen ids that no longer match', () => {
    expect(ids(rotateMatches([m('a'), m('b')], ['x', 'a', 'y']))).toEqual(['b', 'a']);
  });

  it('does not change the input', () => {
    const input = [m('a'), m('b')];
    rotateMatches(input, ['a']);
    expect(ids(input)).toEqual(['a', 'b']);
  });
});

describe('scanning again', () => {
  it('never shows the same player twice in a row while someone else matches', () => {
    const pool = [m('a'), m('b'), m('c')];
    let seen: string[] = [];
    const shown: string[] = [];
    for (let i = 0; i < 7; i++) {
      const next = rotateMatches(pool, seen)[0]!.profile.id;
      shown.push(next);
      seen = markSeen(seen, next);
    }
    expect(shown).toEqual(['a', 'b', 'c', 'a', 'b', 'c', 'a']);
  });

  it('shows a newcomer before anyone seen, even mid-cycle', () => {
    let seen = markSeen(markSeen([], 'a'), 'b');
    expect(rotateMatches([m('a'), m('b'), m('new'), m('c')], seen)[0]!.profile.id).toBe('new');
    seen = markSeen(seen, 'new');
    expect(rotateMatches([m('a'), m('b'), m('new'), m('c')], seen)[0]!.profile.id).toBe('c');
  });

  it('can only repeat when one player matches', () => {
    expect(ids(rotateMatches([m('a')], ['a']))).toEqual(['a']);
  });
});

describe('markSeen', () => {
  it('moves a player to the most recent end without duplicates', () => {
    expect(markSeen(['a', 'b', 'c'], 'a')).toEqual(['b', 'c', 'a']);
    expect(markSeen([], 'a')).toEqual(['a']);
  });

  it('drops the oldest past the cap', () => {
    expect(markSeen(['a', 'b', 'c'], 'd', 3)).toEqual(['b', 'c', 'd']);
    const full = Array.from({ length: SEEN_CAP }, (_, i) => `p${i}`);
    const next = markSeen(full, 'new');
    expect(next).toHaveLength(SEEN_CAP);
    expect(next[0]).toBe('p1');
    expect(next[SEEN_CAP - 1]).toBe('new');
  });
});

describe('parseSeen', () => {
  it('reads a stored list and rejects anything else', () => {
    expect(parseSeen('["a","b"]')).toEqual(['a', 'b']);
    expect(parseSeen('["a",3,null,""]')).toEqual(['a']);
    expect(parseSeen('{"a":1}')).toEqual([]);
    expect(parseSeen('not json')).toEqual([]);
    expect(parseSeen(null)).toEqual([]);
  });
});
