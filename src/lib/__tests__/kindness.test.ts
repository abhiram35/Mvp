import { isHarsh } from '../kindness';

describe('isHarsh', () => {
  it('flags swear words from the filter list', () => {
    expect(isHarsh('what the fuck was that')).toBe(true);
    expect(isHarsh('bsdk peek kar')).toBe(true);
  });
  it('flags insults aimed at a person', () => {
    expect(isHarsh("you're trash")).toBe(true);
    expect(isHarsh('u r such a noob lol')).toBe(true);
    expect(isHarsh('you are so useless at this game')).toBe(true);
    expect(isHarsh('tu pagal hai kya')).toBe(true);
    expect(isHarsh('just uninstall')).toBe(true);
    expect(isHarsh('nobody asked')).toBe(true);
  });
  it('leaves normal gaming talk alone', () => {
    expect(isHarsh('Ascent B site is trash after the update')).toBe(false);
    expect(isHarsh('Anyone up for ranked tonight? Need a controller main')).toBe(false);
    expect(isHarsh('GG everyone, that clutch was insane')).toBe(false);
    expect(isHarsh('I was a noob last season, now Diamond 2')).toBe(false);
    expect(isHarsh('Bot lane needs help')).toBe(false);
    expect(isHarsh('')).toBe(false);
    expect(isHarsh(null)).toBe(false);
  });
});
