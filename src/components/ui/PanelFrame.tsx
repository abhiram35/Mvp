import { StyleSheet, View, type ViewStyle } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { useTheme, type AppTheme } from '../../theme';

// ── Media panel decoration + screen texture ─────────────────────────────────
/**
 * Media panel decoration, per the theme's `panelStyle`: corner brackets (Protocol / Defuse),
 * a thin accent frame (Ronin), or nothing. Put it last inside the panel. `theme` overrides the
 * active theme (theme previews).
 */
export function PanelFrame({ theme }: { theme?: AppTheme } = {}) {
  const active = useTheme();
  const t = theme ?? active;
  const style = t.panelStyle ?? 'bracket';
  if (style === 'plain') return null;
  if (style === 'frame') {
    return <View pointerEvents="none" style={[StyleSheet.absoluteFill, { borderWidth: 1, borderColor: t.colors.accent, opacity: 0.5, margin: 8, borderRadius: Math.max(0, t.radius.lg - 4) }]} />;
  }
  const c = t.colors.primary;
  const L = 18;
  const w = 2;
  const corner = (pos: ViewStyle, d: string) => (
    <View pointerEvents="none" style={[{ position: 'absolute', width: L, height: L }, pos]}>
      <Svg width={L} height={L}>
        <Path d={d} stroke={c} strokeWidth={w} fill="none" />
      </Svg>
    </View>
  );
  return (
    <>
      {corner({ top: 8, left: 8 }, `M1 ${L} V1 H${L}`)}
      {corner({ top: 8, right: 8 }, `M0 1 H${L - 1} V${L}`)}
      {corner({ bottom: 8, left: 8 }, `M1 0 V${L - 1} H${L}`)}
      {corner({ bottom: 8, right: 8 }, `M${L - 1} 0 V${L - 1} H0`)}
    </>
  );
}

