import { memo, useId } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Defs, RadialGradient, Rect, Stop } from 'react-native-svg';
import { useTheme, type AppTheme } from '../../theme';

const HEIGHT = 420;

/**
 * Two soft coloured lights at the top of a screen, like stage lighting (in a Game Space the first
 * one takes the game's colour). Drawn once behind the content, so it costs nothing while
 * scrolling. The moving effects live in src/components/fx.
 *
 * `offset`: the height of a navigation header above this view. The lights are shifted up by it, so
 * a header using `<StageLights />` as its background and the screen below it are one picture.
 * `theme`: another theme's lights, for a preview.
 */
export const StageLights = memo(function StageLights({ offset = 0, theme }: { offset?: number; theme?: AppTheme }) {
  const active = useTheme();
  const t = theme ?? active;
  const id = useId().replace(/[^a-zA-Z0-9]/g, '');
  const [one, two] = t.look.glow;
  const [a, b] = t.dark ? [0.42, 0.26] : [0.45, 0.42];
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { overflow: 'hidden' }]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <View style={{ position: 'absolute', left: 0, right: 0, top: -offset, height: HEIGHT }}>
        <Svg width="100%" height="100%">
          <Defs>
            <RadialGradient id={`a${id}`} cx="8%" cy="0%" rx="85%" ry="80%" fx="8%" fy="0%">
              <Stop offset="0" stopColor={one} stopOpacity={a} />
              <Stop offset="1" stopColor={one} stopOpacity={0} />
            </RadialGradient>
            <RadialGradient id={`b${id}`} cx="100%" cy="12%" rx="70%" ry="75%" fx="100%" fy="12%">
              <Stop offset="0" stopColor={two} stopOpacity={b} />
              <Stop offset="1" stopColor={two} stopOpacity={0} />
            </RadialGradient>
          </Defs>
          <Rect x={0} y={0} width="100%" height="100%" fill={`url(#a${id})`} />
          <Rect x={0} y={0} width="100%" height="100%" fill={`url(#b${id})`} />
        </Svg>
      </View>
    </View>
  );
});

/**
 * Background for the navigation header (`headerBackground` in the stack options): the top slice of
 * the same lights the screen below continues, so there's no edge between the two.
 */
export function HeaderStage() {
  const t = useTheme();
  return (
    <View style={{ flex: 1, backgroundColor: t.colors.bg }}>
      <StageLights />
    </View>
  );
}
