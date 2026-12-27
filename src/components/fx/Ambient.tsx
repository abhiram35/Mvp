// The effect that crosses the whole screen, over the content but never in the way: it takes no
// touches, comes and goes, and only runs on the screen you're looking at.
//   neon    a soft band of light sweeps across, like a passing spotlight
//   blossom petals drift down in front of everything
//   tracers a burst streaks past the header (on screens without the rifle)
//   slash   a long, thin cut of light
import { memo, useId } from 'react';
import { Animated, StyleSheet, useWindowDimensions, View } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { mixHex, useTheme } from '../../theme';
import { MuzzleFlash, Petal, Slash, Streak } from './art';
import { track, useFxClock } from './clock';
import { useFxOn } from './store';

const SWEEP = 9000;

const LightSweep = memo(function LightSweep({ color, second, strength }: { color: string; second: string; strength: number }) {
  const { width, height } = useWindowDimensions();
  const id = useId().replace(/[^a-zA-Z0-9]/g, '');
  const v = useFxClock(SWEEP);
  const band = 230;
  const tall = height * 1.35;
  return (
    <Animated.View
      style={{
        position: 'absolute',
        top: -height * 0.17,
        left: 0,
        width: band,
        height: tall,
        opacity: track(v, SWEEP, [[0, 0], [700, 0], [1000, 1], [3000, 1], [3400, 0], [SWEEP, 0]]),
        transform: [{ translateX: track(v, SWEEP, [[700, -band * 1.6], [3400, width + band * 0.6]]) }, { rotate: '18deg' }],
      }}
    >
      <Svg width={band} height={tall}>
        <Defs>
          <LinearGradient id={`w${id}`} x1="0" y1="0" x2="1" y2="0">
            <Stop offset="0" stopColor={color} stopOpacity={0} />
            {/* The core is the two colours, brightened: plain white turns grey over a dark screen. */}
            <Stop offset="0.4" stopColor={color} stopOpacity={0.24 * strength} />
            <Stop offset="0.56" stopColor={mixHex(color, '#FFFFFF', 0.4)} stopOpacity={0.34 * strength} />
            <Stop offset="0.62" stopColor={mixHex(second, '#FFFFFF', 0.35)} stopOpacity={0.34 * strength} />
            <Stop offset="0.74" stopColor={second} stopOpacity={0.2 * strength} />
            <Stop offset="1" stopColor={second} stopOpacity={0} />
          </LinearGradient>
        </Defs>
        <Rect x={0} y={0} width={band} height={tall} fill={`url(#w${id})`} />
      </Svg>
    </Animated.View>
  );
});

/** Fixed so every visit looks the same; `x` in % of the width, times in ms. */
const PETALS = [
  { x: 88, size: 15, total: 11000, wait: 200, sway: 46, spin: 420, flip: 540 },
  { x: 62, size: 10, total: 14000, wait: 1500, sway: 34, spin: -300, flip: 720 },
  { x: 104, size: 17, total: 12500, wait: 3200, sway: 60, spin: 380, flip: 540 },
  { x: 36, size: 11, total: 15500, wait: 2400, sway: 40, spin: -360, flip: 900 },
  { x: 76, size: 9, total: 13000, wait: 5200, sway: 30, spin: 300, flip: 720 },
  { x: 18, size: 13, total: 16500, wait: 6000, sway: 44, spin: -420, flip: 720 },
  { x: 96, size: 11, total: 14500, wait: 7600, sway: 52, spin: 340, flip: 900 },
] as const;

function DriftingPetal({ p, width, height, color }: { p: (typeof PETALS)[number]; width: number; height: number; color: string }) {
  const v = useFxClock(p.total);
  const at = (f: number) => p.wait + (p.total - p.wait) * f;
  const drift = width * 0.42;
  return (
    <Animated.View
      style={{
        position: 'absolute',
        top: 0,
        left: (width * p.x) / 100,
        opacity: track(v, p.total, [[0, 0], [at(0), 0], [at(0.06), 0.95], [at(0.8), 0.85], [at(1), 0]]),
        transform: [
          { translateY: track(v, p.total, [[at(0), -24], [at(1), height * 0.92]]) },
          {
            translateX: track(v, p.total, [
              [at(0), 0],
              [at(0.14), -drift * 0.14 - p.sway * 0.7],
              [at(0.3), -drift * 0.3],
              [at(0.46), -drift * 0.46 - p.sway * 0.8],
              [at(0.62), -drift * 0.62],
              [at(0.8), -drift * 0.8 - p.sway * 0.7],
              [at(1), -drift],
            ]),
          },
          { rotate: track(v, p.total, [[at(0), '0deg'], [at(1), `${p.spin}deg`]]) },
          // Turning edge-on and back, like a real petal catching the air.
          { rotateY: track(v, p.total, [[at(0), '0deg'], [at(1), `${p.flip}deg`]]) },
        ],
      }}
    >
      <Petal size={p.size} color={color} />
    </Animated.View>
  );
}

const PASS = 8200;
const ROUNDS = [
  { t: 1200, y: 96 },
  { t: 1320, y: 110 },
  { t: 1440, y: 101 },
] as const;

const PassingFire = memo(function PassingFire({ color }: { color: string }) {
  const { width } = useWindowDimensions();
  const v = useFxClock(PASS);
  return (
    <>
      {ROUNDS.map(({ t, y }) => (
        <View key={t} style={{ position: 'absolute', left: 0, top: y, transform: [{ rotate: '2deg' }] }}>
          <Animated.View style={{ position: 'absolute', left: -26, top: -26, opacity: track(v, PASS, [[0, 0], [t - 1, 0], [t, 1], [t + 60, 0.8], [t + 75, 0]]) }}>
            <MuzzleFlash size={54} />
          </Animated.View>
          <Animated.View
            style={{
              opacity: track(v, PASS, [[0, 0], [t, 0], [t + 1, 1], [t + 240, 1], [t + 280, 0]]),
              transform: [{ translateX: track(v, PASS, [[t, -120], [t + 280, width + 20]]) }],
            }}
          >
            <Streak width={120} height={3} color={color} head="#FFF6D6" />
          </Animated.View>
        </View>
      ))}
    </>
  );
});

const LONG_CUT = 8800;

const LongSlash = memo(function LongSlash({ color }: { color: string }) {
  const { width } = useWindowDimensions();
  const v = useFxClock(LONG_CUT);
  const size = width * 1.15;
  return (
    <Animated.View
      style={{
        position: 'absolute',
        top: 40,
        left: -width * 0.08,
        opacity: track(v, LONG_CUT, [[0, 0], [1200, 0], [1225, 0.9], [1420, 0.8], [2200, 0], [LONG_CUT, 0]]),
        transform: [
          { translateX: track(v, LONG_CUT, [[1200, -width * 0.4], [1400, 0]]) },
          { translateY: track(v, LONG_CUT, [[1200, width * 0.25], [1400, 0]]) },
          { scale: track(v, LONG_CUT, [[1200, 0.3], [1400, 1]]) },
        ],
      }}
    >
      <Slash width={size} color={color} />
    </Animated.View>
  );
});

/** Put it last inside a screen's root view. `rifle`: the screen already shows the rifle firing. */
export function AmbientFx({ rifle = false }: { rifle?: boolean }) {
  const t = useTheme();
  const on = useFxOn();
  const { width, height } = useWindowDimensions();
  if (!on) return null;
  const { fx, glow } = t.look;
  if (fx === 'tracers' && rifle) return null;
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { overflow: 'hidden' }]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {fx === 'neon' ? <LightSweep color={t.colors.primary} second={glow[1]} strength={t.dark ? 1 : 0.7} /> : null}
      {fx === 'blossom' ? PETALS.map((p, i) => <DriftingPetal key={i} p={p} width={width} height={height} color={i % 3 === 0 ? '#FF9DBF' : '#FFB6CF'} />) : null}
      {fx === 'tracers' ? <PassingFire color={t.colors.primary} /> : null}
      {fx === 'slash' ? <LongSlash color={t.colors.primary} /> : null}
    </View>
  );
}
