// The Play hero tile's version of the theme's scene, plus the light that runs around its edge.
import { useId, useState, type ReactNode } from 'react';
import { Animated, StyleSheet, View } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { alpha, useTheme } from '../../theme';
import { track, useFxClock } from './clock';
import { BlossomFx, GunFx, NeonSign, SlashFx } from './Emblem';

/** Goes inside the hero tile, over its fill and under its text. `ink`: the tile's title colour. */
export function HeroScene({ width, ink }: { width: number; ink: string }) {
  const t = useTheme();
  const { fx, glow } = t.look;
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {fx === 'neon' ? (
        <View style={{ position: 'absolute', right: 14, top: 14 }}>
          <NeonSign width={118} from="#FFFFFF" to={glow[1]} />
        </View>
      ) : null}
      {fx === 'tracers' ? (
        <View style={{ position: 'absolute', left: 16, top: 14 }}>
          <GunFx width={168} color={ink} range={width - 168} tracer="#FFE08A" />
        </View>
      ) : null}
      {fx === 'blossom' ? (
        <View style={{ position: 'absolute', right: -6, top: -6 }}>
          <BlossomFx width={164} />
        </View>
      ) : null}
      {fx === 'slash' ? (
        <View style={{ position: 'absolute', right: 6, top: 4 }}>
          <SlashFx width={170} color="#FFFFFF" />
        </View>
      ) : null}
    </View>
  );
}

const LAP = 4200;

/**
 * A point of light running around the edge of whatever's inside (neon themes; others just get the
 * child). A beam turns behind the content and only the 2px rim lets it through.
 */
export function RunningEdge({ radius, children }: { radius: number; children: ReactNode }) {
  const t = useTheme();
  return t.look.fx === 'neon' ? <NeonEdge radius={radius}>{children}</NeonEdge> : <>{children}</>;
}

function NeonEdge({ radius, children }: { radius: number; children: ReactNode }) {
  const t = useTheme();
  const v = useFxClock(LAP);
  const id = useId().replace(/[^a-zA-Z0-9]/g, '');
  const [box, setBox] = useState<{ w: number; h: number } | null>(null);
  const d = box ? Math.ceil(Math.hypot(box.w, box.h)) : 0;
  const beam = 110;
  return (
    <View
      onLayout={(e) => setBox({ w: Math.round(e.nativeEvent.layout.width), h: Math.round(e.nativeEvent.layout.height) })}
      style={[
        { borderRadius: radius + 2, padding: 2, overflow: 'hidden', backgroundColor: alpha(t.colors.primary, 0.45) },
        t.dark ? { boxShadow: `0 6px 26px ${alpha(t.colors.primary, 0.4)}` } : null,
      ]}
    >
      {box ? (
        <Animated.View
          pointerEvents="none"
          style={{
            position: 'absolute',
            left: (box.w - d) / 2,
            top: (box.h - d) / 2,
            width: d,
            height: d,
            transform: [{ rotate: track(v, LAP, [[0, '0deg'], [LAP, '360deg']]) }],
          }}
        >
          <Svg width={d} height={d}>
            <Defs>
              <LinearGradient id={`r${id}`} x1="0" y1="0" x2="0" y2="1">
                <Stop offset="0" stopColor={t.look.glow[1]} stopOpacity={0} />
                <Stop offset="0.7" stopColor={t.look.glow[1]} stopOpacity={1} />
                <Stop offset="0.93" stopColor="#FFFFFF" stopOpacity={1} />
                <Stop offset="1" stopColor="#FFFFFF" stopOpacity={0} />
              </LinearGradient>
            </Defs>
            <Rect x={d / 2} y={d / 2 - beam} width={d / 2} height={beam} fill={`url(#r${id})`} />
          </Svg>
        </Animated.View>
      ) : null}
      {children}
    </View>
  );
}
