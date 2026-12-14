import { Pressable, View, type StyleProp, type ViewStyle } from 'react-native';
import type { ReactNode } from 'react';
import { spacing, useDesign, useTheme } from '../../theme';
import { Notch } from './base';
import { GradientFill } from './decor';

// ── Card ────────────────────────────────────────────────────────────────────
/**
 * A content block, separated from the page by TONE, not a border.
 *  - variant 'tonal' (default): surface fill, no border; Protocol cuts the top-right corner.
 *  - variant 'hero' (or tone="panel"): the dark media panel with the theme's hero gradient.
 *  - variant 'outline': the old bordered look, for nested content that needs a frame.
 *  - variant 'flat': no fill; just padding and press feedback.
 * `media` renders full-bleed at the top (clip thumbnail, game art). `accent` adds a primary
 * stripe along the top edge (featured / live items).
 */
export function Card({
  children,
  onPress,
  style,
  tone = 'surface',
  variant,
  accent,
  media,
  cut,
  backdrop,
  padded = true,
  accessibilityLabel,
  accessibilityHint,
  testID,
}: {
  children: ReactNode;
  onPress?: () => void;
  style?: StyleProp<ViewStyle>;
  tone?: 'surface' | 'panel';
  variant?: 'tonal' | 'hero' | 'outline' | 'flat';
  accent?: boolean;
  media?: ReactNode;
  /** Protocol corner cut. Defaults on for cut themes; turn off when the card sits on something other than the screen bg (or pass `backdrop`). */
  cut?: boolean;
  /** Colour behind the card, so the corner cut blends in. Defaults to the screen background. */
  backdrop?: string;
  padded?: boolean;
  accessibilityLabel?: string;
  accessibilityHint?: string;
  testID?: string;
}) {
  const t = useTheme();
  const d = useDesign();
  const kind = variant ?? (tone === 'panel' ? 'hero' : 'tonal');
  const hero = kind === 'hero';
  const pad = padded ? spacing.lg : 0;
  const base: ViewStyle = {
    backgroundColor: hero ? t.colors.panel : kind === 'flat' ? 'transparent' : t.colors.surface,
    borderRadius: d.lang.corner === 'soft' ? Math.max(t.radius.lg, 8) : t.radius.lg,
    borderWidth: kind === 'outline' ? 1 : 0,
    borderColor: t.colors.border,
    padding: pad,
    overflow: 'hidden',
  };
  const showCut = (cut ?? d.lang.corner === 'cut') && kind !== 'flat';
  const inner = (
    <>
      {hero ? <GradientFill from={d.hero.from} to={d.hero.to} /> : null}
      {media ? <View style={{ marginHorizontal: -pad, marginTop: -pad, marginBottom: spacing.md }}>{media}</View> : null}
      {children}
      {accent ? <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 3, backgroundColor: t.colors.primary }} /> : null}
      {showCut ? <Notch corner="topRight" color={backdrop ?? t.colors.bg} /> : null}
    </>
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
          pressed && (hero ? { opacity: 0.9 } : { backgroundColor: kind === 'flat' ? d.surface.high : t.colors.surfaceRaised }),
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

