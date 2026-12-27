// A line of light along the top edge of the tab bar: neon runs along it without stopping, tracers
// shoot down it every few seconds. Other themes leave the bar alone.
import { Animated, StyleSheet, useWindowDimensions, View } from 'react-native';
import { alpha, useTheme } from '../../theme';
import { Streak } from './art';
import { track, useFxClock } from './clock';
import { useFxOn } from './store';

const RUN = 4600;
const SHOT = 6400;

export function TabBarFx() {
  const t = useTheme();
  const on = useFxOn();
  const { width } = useWindowDimensions();
  const { fx, glow } = t.look;
  if (!on || (fx !== 'neon' && fx !== 'tracers')) return null;
  return (
    <View pointerEvents="none" style={s.line} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {fx === 'neon' ? <Runner width={width} base={alpha(t.colors.primary, 0.35)} color={glow[1]} /> : <Shot width={width} color={t.colors.primary} />}
    </View>
  );
}

function Runner({ width, base, color }: { width: number; base: string; color: string }) {
  const v = useFxClock(RUN);
  const len = 150;
  return (
    <>
      <View style={[StyleSheet.absoluteFill, { top: 0, height: 1, backgroundColor: base }]} />
      <Animated.View style={{ transform: [{ translateX: track(v, RUN, [[0, -len], [RUN, width + 10]]) }] }}>
        <Streak width={len} height={2} color={color} />
      </Animated.View>
    </>
  );
}

function Shot({ width, color }: { width: number; color: string }) {
  const v = useFxClock(SHOT);
  return (
    <Animated.View
      style={{
        opacity: track(v, SHOT, [[0, 0], [2600, 0], [2601, 1], [2900, 1], [2960, 0]]),
        transform: [{ translateX: track(v, SHOT, [[2600, -130], [2960, width + 10]]) }],
      }}
    >
      <Streak width={130} height={2} color={color} head="#FFF6D6" />
    </Animated.View>
  );
}

const s = StyleSheet.create({ line: { position: 'absolute', left: 0, right: 0, top: 0, height: 2, overflow: 'hidden' } });
