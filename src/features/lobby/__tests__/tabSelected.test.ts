import { isTabSelected } from '../PlayTabButton';

jest.mock('expo-router/js-tabs', () => ({}));

describe('isTabSelected', () => {
  it('reads aria-selected, which the current navigator passes', () => {
    expect(isTabSelected({ 'aria-selected': true })).toBe(true);
    expect(isTabSelected({ 'aria-selected': false, accessibilityState: { selected: true } })).toBe(false);
  });
  it('still reads accessibilityState from older versions', () => {
    expect(isTabSelected({ accessibilityState: { selected: true } })).toBe(true);
    expect(isTabSelected({ accessibilityState: {} })).toBe(false);
    expect(isTabSelected({})).toBe(false);
  });
});
