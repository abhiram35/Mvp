import AsyncStorage from '@react-native-async-storage/async-storage';
import { Animated } from 'react-native';
import { track } from '../clock';
import { setFxOn } from '../store';

jest.mock('@react-native-async-storage/async-storage', () => ({ setItem: jest.fn(() => Promise.resolve()), getItem: jest.fn(() => Promise.resolve(null)) }));

describe('effects', () => {
  it('the navigation pieces they and the tab bar rely on exist at run time', () => {
    // A missing export here is a crash on start that TypeScript can't see.
    const Navigation = jest.requireActual<Record<string, unknown>>('expo-router/react-navigation');
    for (const name of ['NavigationContext', 'HeaderHeightContext', 'PlatformPressable'] as const) {
      expect(Navigation[name]).toBeDefined();
    }
  });

  it('keyframes are given in milliseconds and hold their ends', () => {
    const v = new Animated.Value(0);
    const read = (ms: number) => {
      v.setValue(ms / 1000);
      return (out as unknown as { __getValue(): number }).__getValue();
    };
    const out = track(v, 1000, [[100, 0], [200, 1], [600, 1], [800, 0]]);
    expect(read(0)).toBe(0);
    expect(read(150)).toBeCloseTo(0.5);
    expect(read(400)).toBe(1);
    expect(read(700)).toBeCloseTo(0.5);
    expect(read(1000)).toBe(0);
  });

  it('the switch is remembered', () => {
    setFxOn(false);
    expect(AsyncStorage.setItem).toHaveBeenCalledWith('gg.fx', 'off');
    setFxOn(true);
    expect(AsyncStorage.setItem).toHaveBeenLastCalledWith('gg.fx', 'on');
  });
});
