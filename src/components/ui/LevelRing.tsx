import type { ReactNode } from 'react';
import { Text as RNText, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import { useDesign, useTheme } from '../../theme';

/** 0–1 of the way to the next level (clamped; bad input → 0). */
export function ringProgress(into: number | null | undefined, need: number | null | undefined): number {
  const n = Number(need);
  const i = Number(into);
  if (!Number.isFinite(n) || n <= 0) return Number.isFinite(i) && i > 0 ? 1 : 0;
  if (!Number.isFinite(i) || i <= 0) return 0;
  return Math.min(1, i / n);
}

/**
 * An XP ring around an avatar, like a level badge in a game: a thin track, the progress to the next
 * level in the primary colour (starting at 12 o'clock), and an "LV 7" chip on the bottom edge.
 * `size` is the outer diameter; put an avatar of `size - 2 * (stroke + gap)` inside.
 */
export function LevelRing({
  size,
  progress,
  level,
  stroke = 3,
  gap = 3,
  children,
}: {
  size: number;
  progress: number;
  level: number | null;
  stroke?: number;
  gap?: number;
  children: ReactNode;
}) {
  const t = useTheme();
  const d = useDesign();
  const r = (size - stroke) / 2;
  const circ = 2 * Math.PI * r;
  const p = Math.max(0, Math.min(1, progress));
  const inner = size - 2 * (stroke + gap);
  return (
    <View style={{ width: size, height: size + (level !== null ? 6 : 0) }}>
      <Svg width={size} height={size} style={{ position: 'absolute', top: 0, left: 0 }}>
        <Circle cx={size / 2} cy={size / 2} r={r} stroke={d.track} strokeWidth={stroke} fill="none" />
        {p > 0 ? (
          <Circle
            cx={size / 2}
            cy={size / 2}
            r={r}
            stroke={t.colors.primary}
            strokeWidth={stroke}
            fill="none"
            strokeLinecap="round"
            strokeDasharray={`${circ * p} ${circ}`}
            transform={`rotate(-90 ${size / 2} ${size / 2})`}
          />
        ) : null}
      </Svg>
      <View style={{ position: 'absolute', top: stroke + gap, left: stroke + gap, width: inner, height: inner }}>{children}</View>
      {level !== null ? (
        <View
          style={{
            position: 'absolute',
            bottom: 0,
            alignSelf: 'center',
            paddingHorizontal: 7,
            minHeight: 18,
            justifyContent: 'center',
            borderRadius: 9,
            backgroundColor: t.colors.primary,
            borderWidth: 2,
            borderColor: t.colors.bg,
          }}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        >
          <RNText style={{ color: t.colors.onPrimary, fontFamily: t.fonts.heading, fontSize: 10, lineHeight: 13, letterSpacing: 0.6 }}>
            {`LV ${level}`}
          </RNText>
        </View>
      ) : null}
    </View>
  );
}
