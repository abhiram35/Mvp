import { Ionicons } from '@expo/vector-icons';
import { ActivityIndicator, Pressable, Text as RNText, View, type PressableProps, type StyleProp, type ViewStyle } from 'react-native';
import { contrast, mixHex, spacing, useDesign, useTheme } from '../../theme';
import { Notch, type IconName } from './base';

// ── Button ──────────────────────────────────────────────────────────────────
type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'outline';
/**
 * primary – filled primary (notched in Protocol, HUD highlight in Defuse)
 * secondary – tonal fill, no border (the de-boxed default for second actions)
 * outline – the old bordered secondary, for use on top of tonal cards that need separation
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
  /** Background behind the button, so the Protocol notch blends in. Defaults to the screen background. */
  backdrop,
  accessibilityLabel,
  testID,
}: {
  title: string;
  onPress?: PressableProps['onPress'];
  variant?: ButtonVariant;
  loading?: boolean;
  disabled?: boolean;
  icon?: IconName;
  style?: StyleProp<ViewStyle>;
  size?: 'sm' | 'md';
  backdrop?: string;
  accessibilityLabel?: string;
  testID?: string;
}) {
  const t = useTheme();
  const d = useDesign();
  const c = t.colors;
  const isDisabled = disabled || loading;
  const dangerFg = contrast('#FFFFFF', c.danger) >= 4.5 ? '#FFFFFF' : '#111111';
  const fg =
    variant === 'primary' ? c.onPrimary : variant === 'danger' ? dangerFg : variant === 'secondary' || variant === 'outline' ? c.text : d.primaryText;
  const filled = variant === 'primary' || variant === 'danger';
  const radius = d.lang.corner === 'soft' ? Math.max(t.radius.md, 6) : t.radius.md;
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
          minHeight: size === 'sm' ? 40 : 52,
          paddingHorizontal: size === 'sm' ? spacing.lg : spacing.xl,
          borderRadius: radius,
          alignItems: 'center',
          justifyContent: 'center',
          overflow: 'hidden',
        },
        variant === 'primary' && { backgroundColor: pressed ? c.primaryPressed : c.primary },
        variant === 'danger' && { backgroundColor: c.danger, opacity: pressed ? 0.8 : 1 },
        variant === 'secondary' && { backgroundColor: pressed ? mixHex(d.chip.bg, c.text, 0.08) : d.chip.bg },
        variant === 'outline' && { backgroundColor: pressed ? c.surfaceRaised : 'transparent', borderWidth: 1, borderColor: c.border },
        variant === 'ghost' && { backgroundColor: pressed ? c.surfaceRaised : 'transparent' },
        isDisabled && { opacity: 0.5 },
        style,
      ]}
    >
      {/* Defuse-style HUD bevel: a lighter line along the top of filled square buttons. */}
      {filled && d.lang.corner === 'square' ? (
        <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 2, backgroundColor: '#FFFFFF', opacity: 0.22 }} />
      ) : null}
      {loading ? (
        <ActivityIndicator color={fg} />
      ) : (
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          {icon ? <Ionicons name={icon} size={size === 'sm' ? 16 : 18} color={fg} style={{ marginRight: spacing.sm }} /> : null}
          <RNText
            style={{
              fontFamily: t.fonts.heading,
              fontSize: size === 'sm' ? 16 : 19,
              color: fg,
              letterSpacing: t.shape.headingLetterSpacing,
              textTransform: t.shape.headingUppercase ? 'uppercase' : 'none',
            }}
          >
            {title}
          </RNText>
        </View>
      )}
      {filled ? <Notch corner="topRight" color={backdrop ?? c.bg} size={size === 'sm' ? 8 : undefined} /> : null}
    </Pressable>
  );
}

