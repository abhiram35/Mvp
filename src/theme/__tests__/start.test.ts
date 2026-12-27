import { LOOK, markReplaced, startingTheme, takeReplaced } from '../start';

describe('startingTheme', () => {
  it('moves everyone to the new look once, whatever built-in theme they had', () => {
    for (const saved of ['protocol', 'defuse', 'ronin']) expect(startingTheme(saved, null)).toEqual({ id: 'arena', moved: true, replaced: true });
  });
  it('has nothing to tell someone who never picked a theme', () => {
    expect(startingTheme(null, null)).toEqual({ id: 'arena', moved: true, replaced: false });
    expect(startingTheme('gone', null)).toEqual({ id: 'arena', moved: true, replaced: false });
  });
  it('keeps a theme the player made', () => {
    expect(startingTheme('custom:123', null)).toEqual({ id: 'custom:123', moved: true, replaced: false });
  });
  it('after that, their choice stays', () => {
    for (const id of ['defuse', 'strike', 'arena']) expect(startingTheme(id, LOOK)).toEqual({ id, moved: false, replaced: false });
    for (const none of [null, 'gone']) expect(startingTheme(none, LOOK)).toEqual({ id: 'arena', moved: false, replaced: false });
  });
});

it('says once that a picked theme was replaced', () => {
  expect(takeReplaced()).toBe(false);
  markReplaced();
  expect(takeReplaced()).toBe(true);
  expect(takeReplaced()).toBe(false);
});
