import { Ionicons } from '@expo/vector-icons';
import { ActivityIndicator, Pressable, StyleSheet, Text as RNText, View, type PressableProps, type StyleProp, type ViewStyle } from 'react-native';
import { scriptTextStyle, useLanguage } from '../../lib/i18n';
import { alpha, contrast, mixHex, spacing, useDesign, useTheme } from '../../theme';
import type { IconName } from './base';
import { GradientFill } from './decor';
import { useSurfaceLevel } from './surface';

// ── Button ──────────────────────────────────────────────────────────────────
type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'outline';
/**
 * primary – the one accent button: the theme's fill (primary into its gradient partner, or flat),
 *           full width of its parent unless `style` says otherwise. On dark themes it glows softly
 *           in its own colour (like a game's "Play" button); never while disabled or pressed
 * Corners, capitals and slant come from the theme's look.
 * secondary – the raised surface; one tone higher inside a Card (automatic, or force it with `onCard`)
 * outline – same as secondary (kept for old call sites; there are no borders any more)
 * ghost – text only; danger – filled danger
 */
export function Button({
  title,
  onPress,
  variant = 'primary',
  loading,
  disabled,
  icon,
  style,
  size = 'md',
  onCard,
  accessibilityLabel,
  testID,
  iconOnly,
}: {
  title: string;
  onPress?: PressableProps['onPress'];
  variant?: ButtonVariant;
  loading?: boolean;
  disabled?: boolean;
  icon?: IconName;
  style?: StyleProp<ViewStyle>;
  size?: 'sm' | 'md';
  /** The button sits on a Card (raised surface): secondary / outline use one tone higher so they stay visible. */
  onCard?: boolean;
  /** Ignored (no notches). */
  backdrop?: string;
  accessibilityLabel?: string;
  testID?: string;
  /** Square button with just the icon (the title becomes its accessibility label). */
  iconOnly?: boolean;
}) {
  const t = useTheme();
  const d = useDesign();
  const lang = useLanguage();
  const c = t.colors;
  const isDisabled = disabled || loading;
  const dangerFg = contrast('#FFFFFF', c.danger) >= 4.5 ? '#FFFFFF' : '#111111';
  const fg =
    variant === 'primary' ? c.onPrimary : variant === 'danger' ? dangerFg : variant === 'secondary' || variant === 'outline' ? c.text : d.primaryText;
  // On a Card the raised tone would vanish, so step up one tone (automatic inside <Card>; `onCard` forces it).
  const level = useSurfaceLevel();
  const tonal =
    level === 'high' ? mixHex(d.surface.high, c.text, 0.1) : onCard || level === 'raised' ? d.surface.high : d.surface.raised;
  // Capitals are wider and look larger, so they're set a size smaller.
  const fontPx = size === 'sm' ? (d.look.uppercase ? 13 : 14) : d.look.uppercase ? 15 : 16;
  const slant = !iconOnly && variant !== 'ghost' ? d.look.skew : 0;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? title}
      testID={testID}
      accessibilityState={{ disabled: !!isDisabled, busy: !!loading }}
      onPress={onPress}
      disabled={isDisabled}
      // Small buttons are 40 tall; the slop brings the touch target to 44+.
      hitSlop={size === 'sm' ? { top: 4, bottom: 4 } : undefined}
      style={({ pressed }) => [
        {
          minHeight: size === 'sm' ? 40 : 48,
          paddingHorizontal: iconOnly ? 0 : size === 'sm' ? spacing.md : spacing.lg,
          ...(iconOnly ? { width: size === 'sm' ? 40 : 48 } : null),
          paddingVertical: spacing.sm,
          borderRadius: d.radius.button,
          alignItems: 'center',
          justifyContent: 'center',
        },
        // Some themes lean their buttons, like a shooter's menu (the label stays upright).
        slant > 0 && { transform: [{ skewX: `-${slant}deg` }] },
        variant === 'primary' && { backgroundColor: pressed ? c.primaryPressed : c.primary },
        variant === 'primary' && t.dark && !isDisabled && !pressed && size === 'md' && !iconOnly && { boxShadow: `0 0 18px ${alpha(c.primary, 0.38)}` },
        variant === 'danger' && { backgroundColor: c.danger, opacity: pressed ? 0.8 : 1 },
        (variant === 'secondary' || variant === 'outline') && { backgroundColor: pressed ? mixHex(tonal, c.text, 0.08) : tonal, borderWidth: 1, borderColor: d.edge },
        variant === 'ghost' && { backgroundColor: pressed ? d.surface.raised : 'transparent' },
        isDisabled && { opacity: 0.5 },
        style,
      ]}
    >
      {variant === 'primary' && d.fill[0] !== d.fill[1] ? (
        <View pointerEvents="none" style={[StyleSheet.absoluteFill, { borderRadius: d.radius.button, overflow: 'hidden' }]}>
          <GradientFill from={d.fill[0]} to={d.fill[1]} direction="horizontal" />
        </View>
      ) : null}
      {loading ? (
        <ActivityIndicator color={fg} />
      ) : (
        <View style={[{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center' }, slant ? { transform: [{ skewX: `${slant}deg` }] } : null]}>
          {icon ? <Ionicons name={icon} size={size === 'sm' ? 16 : 20} color={fg} style={iconOnly ? undefined : { marginRight: size === 'sm' ? 6 : spacing.sm }} /> : null}
          {iconOnly ? null : (
            <RNText
              // Buttons share rows on narrow phones: a short label shrinks a little before it would wrap.
              {...(size === 'sm' || title.length <= 16 ? { numberOfLines: 1, adjustsFontSizeToFit: true, minimumFontScale: 0.75 } : null)}
              style={[
                { fontFamily: t.fonts.heading, fontSize: fontPx, lineHeight: Math.round(fontPx * 1.3), color: fg, letterSpacing: d.look.tracking, textTransform: d.look.uppercase ? 'uppercase' : 'none', flexShrink: 1, textAlign: 'center' },
                scriptTextStyle(lang, fontPx),
              ]}
            >
              {title}
            </RNText>
          )}
        </View>
      )}
    </Pressable>
  );
}
