import { LOOK, startingTheme } from '../start';

describe('startingTheme', () => {
  it('moves everyone to the new look once, whatever built-in theme they had', () => {
    for (const saved of [null, 'protocol', 'defuse', 'ronin']) expect(startingTheme(saved, null)).toEqual({ id: 'arena', moved: true });
  });
  it('keeps a theme the player made', () => {
    expect(startingTheme('custom:123', null)).toEqual({ id: 'custom:123', moved: true });
  });
  it('after that, their choice stays', () => {
    expect(startingTheme('defuse', LOOK)).toEqual({ id: 'defuse', moved: false });
    expect(startingTheme('strike', LOOK)).toEqual({ id: 'strike', moved: false });
    expect(startingTheme(null, LOOK)).toEqual({ id: 'arena', moved: false });
    expect(startingTheme('gone', LOOK)).toEqual({ id: 'arena', moved: false });
  });
});
