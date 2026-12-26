import { asDuoWith, asGender, duoWithLabel, hiddenFromChoosers, toggleDuoWith } from '../gender';

describe('asGender / asDuoWith', () => {
  it('keeps known values only', () => {
    expect(asGender('woman')).toBe('woman');
    expect(asGender('prefer_not')).toBe('prefer_not');
    expect(asGender('robot')).toBeNull();
    expect(asGender(undefined)).toBeNull();
    expect(asDuoWith(['non_binary', 'woman', 'woman', 'prefer_not', 3])).toEqual(['woman', 'non_binary']);
    expect(asDuoWith(null)).toEqual([]);
  });
});

describe('toggleDuoWith', () => {
  it('adds and removes, in a fixed order', () => {
    expect(toggleDuoWith([], 'non_binary')).toEqual(['non_binary']);
    expect(toggleDuoWith(['non_binary'], 'woman')).toEqual(['woman', 'non_binary']);
    expect(toggleDuoWith(['woman', 'non_binary'], 'woman')).toEqual(['non_binary']);
  });

  it('all three is the same as anyone', () => {
    expect(toggleDuoWith(['woman', 'man'], 'non_binary')).toEqual([]);
  });
});

describe('duoWithLabel', () => {
  it('reads naturally', () => {
    expect(duoWithLabel([])).toBe('Anyone');
    expect(duoWithLabel(['woman'])).toBe('Women');
    expect(duoWithLabel(['non_binary', 'woman'])).toBe('Women & non-binary');
  });
});

describe('hiddenFromChoosers', () => {
  it('is true until a gender is shared', () => {
    expect(hiddenFromChoosers(null)).toBe(true);
    expect(hiddenFromChoosers('prefer_not')).toBe(true);
    expect(hiddenFromChoosers('man')).toBe(false);
  });
});
