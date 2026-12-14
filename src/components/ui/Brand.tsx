import { Text as RNText, View } from 'react-native';
import Svg, { Circle, Path, Polygon } from 'react-native-svg';
import { spacing, useTheme } from '../../theme';

// ── Wordmark ────────────────────────────────────────────────────────────────
/** The Vinq logo in the active theme's style. Ronin adds the clan crest. */
export function Wordmark({ size = 30 }: { size?: number }) {
  const t = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }} accessibilityRole="header" accessibilityLabel="Vinq">
      <VinqMark size={size * 1.25} />
      <RNText style={{ fontFamily: t.fonts.display, fontSize: size, color: t.colors.text, letterSpacing: t.id === 'ronin' ? 3 : 2 }}>VINQ</RNText>
    </View>
  );
}

/**
 * The Vinq crest (brand logo): a team badge with the "last slot" V carved out.
 * Coloured from the active theme: light themes use a navy panel shield with a primary-colour slot,
 * dark themes use a primary shield with an info-colour slot. Master files: assets/brand/vinq-crest*.svg.
 */
export function VinqMark({ size = 40 }: { size?: number }) {
  const t = useTheme();
  const shield = t.dark ? t.colors.primary : t.colors.panel;
  const slot = t.dark ? t.colors.info : t.colors.primary;
  return (
    <Svg width={size} height={size} viewBox="0 0 100 100" accessibilityElementsHidden importantForAccessibility="no">
      <Path d="M50 6 L88 18 L88 50 C88 72 72 86 50 95 C28 86 12 72 12 50 L12 18 Z" fill={shield} />
      <Polygon points="28.72,32.2 39.92,32.2 50,52.36 54.73,42.91 63.69,47.39 53.36,68.04 46.64,68.04" fill={t.colors.bg} />
      <Polygon points="60.08,32.2 71.28,32.2 64.56,45.64 55.6,41.16" fill={slot} />
    </Svg>
  );
}

/** Ronin family crest (mon). */
export function Crest({ size = 40, color }: { size?: number; color?: string }) {
  const t = useTheme();
  const c = color ?? t.colors.accent;
  return (
    <Svg width={size} height={size} viewBox="0 0 40 40" accessibilityElementsHidden importantForAccessibility="no">
      <Circle cx={20} cy={20} r={18} fill="none" stroke={c} strokeWidth={2} />
      <Circle cx={20} cy={20} r={12} fill="none" stroke={c} strokeWidth={1} />
      <Polygon points="20,4 23,17 36,20 23,23 20,36 17,23 4,20 17,17" fill={c} />
    </Svg>
  );
}

