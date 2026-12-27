// Each theme's signature scene, small beside a heading or large on the Play hero tile:
//   neon    a controller sign that flickers on, glows and now and then blinks
//   tracers a rifle that fires a three-round burst: muzzle flash, tracers, casings, a wisp of smoke
//   blossom a cherry branch whose flowers open, sway and drop a petal
//   slash   a blade that cuts across
// Decoration only: no touches, hidden from screen readers, still when effects are off.
import { memo } from 'react';
import { Animated, StyleSheet, View } from 'react-native';
import { useTheme, type AppTheme } from '../../theme';
import { Branch, BRANCH, Flower, MuzzleFlash, NeonPad, Petal, Puff, Rifle, RIFLE, Slash, Streak } from './art';
import { track, useFxClock, useFxIntro } from './clock';

/** A smooth back-and-forth over one clock turn (sampled sine). */
export function wave(v: Animated.Value, amount: number, unit: 'deg' | '' = ''): Animated.AnimatedInterpolation<number | string> {
  const n = 12;
  const at = Array.from({ length: n + 1 }, (_, i) => i / n);
  const out = at.map((x) => Math.sin(x * Math.PI * 2) * amount);
  return v.interpolate({ inputRange: at, outputRange: (unit ? out.map((x) => `${x.toFixed(3)}${unit}`) : out) as never }) as Animated.AnimatedInterpolation<number | string>;
}

// ── Rifle ───────────────────────────────────────────────────────────────────
const FIRE = 5600;
const SHOTS = [700, 830, 960] as const;
const LAST = SHOTS[2];

/** `range`: how far the tracers fly from the muzzle. `flip`: aim left. */
export const GunFx = memo(function GunFx({ width, color, range, flip, tracer = '#FF9A2E' }: { width: number; color: string; range: number; flip?: boolean; tracer?: string }) {
  const v = useFxClock(FIRE);
  const k = width / RIFLE.w;
  const height = RIFLE.h * k;
  const mx = RIFLE.muzzle.x * k;
  const my = RIFLE.muzzle.y * k;
  const flash = Math.max(26, 64 * k);
  const puff = Math.max(22, 48 * k);
  const streak = Math.min(90, Math.max(46, range * 0.35));
  const kick: [number, number][] = [[0, 0], ...SHOTS.flatMap((t): [number, number][] => [[t, 0], [t + 22, 1], [t + 125, 0.08]]), [LAST + 240, 0], [FIRE, 0]];
  const burst = (from: number, to: number, off: number, start: number, len: number): [number, number][] =>
    SHOTS.flatMap((t): [number, number][] => [[t + start - 1, off], [t + start, from], [t + start + len, to], [t + start + len + 1, off]]);
  return (
    <View pointerEvents="none" style={{ width, height, transform: flip ? [{ scaleX: -1 }] : [] }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {SHOTS.map((t) => (
        <Animated.View
          key={t}
          style={{
            position: 'absolute',
            left: mx - streak * 0.4,
            top: my - 1.5,
            opacity: track(v, FIRE, [[0, 0], [t, 0], [t + 1, 1], [t + 150, 1], [t + 190, 0]]),
            transform: [{ translateX: track(v, FIRE, [[t, 0], [t + 190, range]]) }],
          }}
        >
          <Streak width={streak} height={3} color={tracer} head="#FFF6D6" />
        </Animated.View>
      ))}
      <Animated.View
        style={{
          transform: [
            { translateX: track(v, FIRE, kick.map(([ms, x]) => [ms, x * -Math.max(3, 9 * k)])) },
            { rotate: track(v, FIRE, kick.map(([ms, x]) => [ms, `${(x * -2.2).toFixed(2)}deg`])) },
          ],
        }}
      >
        <Rifle width={width} color={color} />
        <Animated.View
          style={{
            position: 'absolute',
            left: mx - flash * 0.32,
            top: my - flash / 2,
            opacity: track(v, FIRE, [[0, 0], ...burst(1, 0.85, 0, 0, 55), [FIRE, 0]]),
            transform: [{ scale: track(v, FIRE, [[0, 0.7], ...burst(0.75, 1.25, 0.7, 0, 55), [FIRE, 0.7]]) }],
          }}
        >
          <MuzzleFlash size={flash} />
        </Animated.View>
      </Animated.View>
      {/* Spent casings, tumbling out of the ejection port. */}
      {SHOTS.map((t, i) => {
        const reach = Math.max(16, 60 * k);
        return (
          <Animated.View
            key={`c${t}`}
            style={{
              position: 'absolute',
              left: RIFLE.port.x * k,
              top: RIFLE.port.y * k,
              width: Math.max(5, 11 * k),
              height: Math.max(2, 4.5 * k),
              borderRadius: 1.5,
              backgroundColor: '#F2C14E',
              opacity: track(v, FIRE, [[0, 0], [t + 9, 0], [t + 10, 1], [t + 560, 1], [t + 680, 0]]),
              transform: [
                { translateX: track(v, FIRE, [[t, 0], [t + 680, -reach * (0.7 + i * 0.28)]]) },
                { translateY: track(v, FIRE, [[t, 0], [t + 90, -reach * 0.52], [t + 190, -reach * 0.74], [t + 290, -reach * 0.66], [t + 420, -reach * 0.16], [t + 560, reach * 0.66], [t + 680, reach * 1.4]]) },
                { rotate: track(v, FIRE, [[t, '0deg'], [t + 680, `${-540 - i * 90}deg`]]) },
              ],
            }}
          />
        );
      })}
      <Animated.View
        style={{
          position: 'absolute',
          left: mx - puff * 0.3,
          top: my - puff / 2,
          opacity: track(v, FIRE, [[0, 0], [LAST + 60, 0], [LAST + 260, 0.6], [LAST + 1500, 0]]),
          transform: [
            { translateX: track(v, FIRE, [[LAST + 60, 0], [LAST + 1500, puff * 0.35]]) },
            { translateY: track(v, FIRE, [[LAST + 60, 0], [LAST + 1500, -puff * 0.7]]) },
            { scale: track(v, FIRE, [[LAST + 60, 0.35], [LAST + 1500, 1.7]]) },
          ],
        }}
      >
        <Puff size={puff} color={color} />
      </Animated.View>
    </View>
  );
});

// ── Neon sign ───────────────────────────────────────────────────────────────
const HUM = 7200;

export const NeonSign = memo(function NeonSign({ width, from, to }: { width: number; from: string; to: string }) {
  const lit = useFxIntro(1000, 150);
  const hum = useFxClock(HUM);
  const on = track(lit, 1000, [[0, 0.1], [70, 1], [140, 0.14], [250, 0.9], [320, 0.25], [420, 1], [1000, 1]]);
  return (
    <View pointerEvents="none" style={{ width, height: (width * 64) / 96 }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Animated.View
        style={[
          StyleSheet.absoluteFill,
          { opacity: Animated.multiply(on, track(hum, HUM, [[0, 0.75], [1200, 1], [2400, 0.7], [3600, 1], [4800, 0.8], [4850, 0.15], [4920, 0.95], [5010, 0.3], [5070, 1], [7200, 0.75]])) },
        ]}
      >
        <NeonPad width={width} from={from} to={to} part="glow" />
      </Animated.View>
      <Animated.View style={{ opacity: Animated.multiply(on, track(hum, HUM, [[0, 1], [4800, 1], [4850, 0.3], [4920, 1], [5010, 0.5], [5070, 1], [7200, 1]])) }}>
        <NeonPad width={width} from={from} to={to} part="tubes" />
      </Animated.View>
    </View>
  );
});

// ── Cherry branch ───────────────────────────────────────────────────────────
const SWAY = 6400;
const BLOOM = 1900;
const DROP = 7600;

export const BlossomFx = memo(function BlossomFx({ width }: { width: number }) {
  const bloom = useFxIntro(BLOOM, 200);
  const sway = useFxClock(SWAY);
  const drop = useFxClock(DROP);
  const k = width / BRANCH.w;
  const height = BRANCH.h * k;
  return (
    <View pointerEvents="none" style={{ width, height }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {BRANCH.flowers.slice(2, 5).map((f, i) => {
        const t = 900 + i * 2300;
        return (
          <Animated.View
            key={i}
            style={{
              position: 'absolute',
              left: f.x * k,
              top: f.y * k,
              opacity: track(drop, DROP, [[0, 0], [t, 0], [t + 200, 0.95], [t + 1500, 0.8], [t + 2100, 0]]),
              transform: [
                { translateX: track(drop, DROP, [[t, 0], [t + 600, -16], [t + 1200, -14], [t + 2100, -40]]) },
                { translateY: track(drop, DROP, [[t, 0], [t + 2100, 62]]) },
                { rotate: track(drop, DROP, [[t, '0deg'], [t + 2100, '-250deg']]) },
              ],
            }}
          >
            <Petal size={Math.max(8, 9 * k)} />
          </Animated.View>
        );
      })}
      {/* Swings from the corner it grows out of. */}
      <Animated.View style={{ width, height, transform: [{ translateX: width / 2 }, { translateY: -height / 2 }, { rotate: wave(sway, 1.8, 'deg') as never }, { translateX: -width / 2 }, { translateY: height / 2 }] }}>
        <Branch width={width} />
        {BRANCH.flowers.map((f, i) => {
          const size = f.size * k;
          const t = 80 + i * 210;
          return (
            <Animated.View
              key={i}
              style={{
                position: 'absolute',
                left: f.x * k - size / 2,
                top: f.y * k - size / 2,
                transform: [
                  { scale: track(bloom, BLOOM, [[0, 0], [t, 0], [t + 340, 1.16], [t + 520, 0.97], [t + 640, 1], [BLOOM, 1]]) },
                  { rotate: track(bloom, BLOOM, [[t, `${f.turn - 80}deg`], [t + 640, `${f.turn}deg`]]) },
                ],
              }}
            >
              <Flower size={size} />
            </Animated.View>
          );
        })}
      </Animated.View>
    </View>
  );
});

// ── Blade ───────────────────────────────────────────────────────────────────
const CUT = 5200;

export const SlashFx = memo(function SlashFx({ width, color }: { width: number; color: string }) {
  const v = useFxClock(CUT);
  return (
    <Animated.View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{
        opacity: track(v, CUT, [[0, 0], [700, 0], [730, 1], [980, 1], [1700, 0], [CUT, 0]]),
        transform: [
          { translateX: track(v, CUT, [[700, -width * 0.32], [880, 0]]) },
          { translateY: track(v, CUT, [[700, width * 0.2], [880, 0]]) },
          { scale: track(v, CUT, [[700, 0.35], [880, 1], [1700, 1.04]]) },
        ],
      }}
    >
      <Slash width={width} color={color} />
    </Animated.View>
  );
});

/**
 * The scene beside a heading. `room` is the free width to its left: a rifle aims that way, and its
 * tracers cross it (give the heading `zIndex: 1`, so they pass behind the words). `theme`: another theme's scene, for a preview.
 */
export function ThemeEmblem({ room, large = false, theme }: { room: number; large?: boolean; theme?: AppTheme }) {
  const active = useTheme();
  const t = theme ?? active;
  switch (t.look.fx) {
    case 'neon':
      return <NeonSign width={large ? 148 : 78} from={t.colors.primary} to={t.look.glow[1]} />;
    case 'tracers':
      return <GunFx width={large ? 186 : 112} color={t.colors.text} range={room + 60} flip tracer={t.colors.primary} />;
    case 'blossom':
      return <BlossomFx width={large ? 176 : 104} />;
    case 'slash':
      return <SlashFx width={large ? 160 : 96} color={t.colors.primary} />;
  }
}
