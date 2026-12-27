import { Pressable, View, type StyleProp, type ViewStyle } from 'react-native';
import type { ReactNode } from 'react';
import { spacing, useDesign, useTheme } from '../../theme';
import { SurfaceContext, type SurfaceLevel } from './surface';

// ── Card ────────────────────────────────────────────────────────────────────
/**
 * A content block on the one raised surface: the theme's card radius, a thin lit edge, no shadow,
 * 16px padding (20 with `roomy`).
 *  - variant 'tonal' (default): the raised surface.
 *  - variant 'hero' (or tone="panel"): the dark media panel, flat (no gradient, no decoration).
 *  - variant 'outline': same as tonal, one tone higher (for a card nested in a card).
 *  - variant 'flat': no fill; just padding and press feedback.
 * `media` renders full-bleed at the top (clip thumbnail, game art).
 * `accent`, `cut` and `backdrop` are accepted for old call sites and ignored.
 */
export function Card({
  children,
  onPress,
  style,
  tone = 'surface',
  variant,
  media,
  padded = true,
  roomy,
  accessibilityLabel,
  accessibilityHint,
  testID,
}: {
  children: ReactNode;
  onPress?: () => void;
  style?: StyleProp<ViewStyle>;
  tone?: 'surface' | 'panel';
  variant?: 'tonal' | 'hero' | 'outline' | 'flat';
  /** Ignored (no accent stripes). */
  accent?: boolean;
  media?: ReactNode;
  /** Ignored (no cut corners). */
  cut?: boolean;
  /** Ignored. */
  backdrop?: string;
  padded?: boolean;
  /** 20px padding instead of 16 (a featured card). */
  roomy?: boolean;
  accessibilityLabel?: string;
  accessibilityHint?: string;
  testID?: string;
}) {
  const t = useTheme();
  const d = useDesign();
  const kind = variant ?? (tone === 'panel' ? 'hero' : 'tonal');
  const hero = kind === 'hero';
  const pad = padded ? (roomy ? spacing.lg + spacing.xs : spacing.lg) : 0;
  const fill = hero ? t.colors.panel : kind === 'flat' ? 'transparent' : kind === 'outline' ? d.surface.high : d.surface.raised;
  const base: ViewStyle = {
    backgroundColor: fill,
    borderRadius: d.radius.card,
    padding: pad,
    overflow: 'hidden',
    // A lit edge, so cards read as panels on the stage.
    ...(kind !== 'flat' ? { borderWidth: 1, borderColor: d.edge } : null),
  };
  // Tells secondary buttons (and other tonal controls) inside which tone they sit on.
  const level: SurfaceLevel = kind === 'tonal' ? 'raised' : kind === 'outline' ? 'high' : 'base';
  const inner = (
    <SurfaceContext.Provider value={level}>
      {media ? <View style={{ marginHorizontal: -pad, marginTop: -pad, marginBottom: spacing.md }}>{media}</View> : null}
      {children}
    </SurfaceContext.Provider>
  );
  if (onPress) {
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
        accessibilityHint={accessibilityHint}
        testID={testID}
        onPress={onPress}
        style={({ pressed }) => [
          base,
          pressed && (hero ? { opacity: 0.9 } : { backgroundColor: kind === 'flat' ? d.surface.raised : d.surface.high }),
          style,
        ]}
      >
        {inner}
      </Pressable>
    );
  }
  return (
    <View testID={testID} style={[base, style]}>
      {inner}
    </View>
  );
}
