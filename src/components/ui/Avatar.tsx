import { Ionicons } from '@expo/vector-icons';
import { Image, Text as RNText, View, type ViewStyle } from 'react-native';
import { useDesign, useTheme } from '../../theme';
import { Notch, type IconName } from './base';

// ── Avatar ──────────────────────────────────────────────────────────────────
/** Protocol / Defuse: square with a cut corner. Ronin (and round custom themes): round with an accent ring. */
export function Avatar({
  uri,
  name,
  size = 44,
  highlight,
  icon,
  backdrop,
  online,
}: {
  uri?: string | null;
  name?: string | null;
  size?: number;
  highlight?: boolean;
  /** Show an icon instead of initials (e.g. 'people' for group chats). */
  icon?: IconName;
  /** Colour behind the avatar, so the Protocol notch blends in (pass t.colors.panel on dark panels). */
  backdrop?: string;
  /** Small presence dot at the bottom-right. */
  online?: boolean;
}) {
  const t = useTheme();
  const d = useDesign();
  const initials = (name ?? '?').trim().slice(0, 2).toUpperCase();
  const round = !!t.shape.round;
  const box: ViewStyle = {
    width: size,
    height: size,
    borderRadius: round ? size / 2 : t.radius.sm,
    backgroundColor: highlight ? t.colors.primary : d.chip.bg,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    borderWidth: round ? 2 : 0,
    borderColor: t.colors.accent,
  };
  const dot = Math.max(10, Math.round(size * 0.24));
  return (
    <View style={{ width: size, height: size }}>
      <View style={box}>
        {uri ? (
          <Image source={{ uri }} style={{ width: size, height: size }} accessibilityIgnoresInvertColors />
        ) : icon ? (
          <Ionicons name={icon} size={size * 0.5} color={highlight ? t.colors.onPrimary : t.colors.text} />
        ) : (
          <RNText style={{ color: highlight ? t.colors.onPrimary : t.colors.text, fontFamily: t.fonts.heading, fontSize: size * 0.4 }}>{initials}</RNText>
        )}
        {!round ? <Notch corner="bottomRight" color={backdrop ?? t.colors.bg} size={Math.round(size * 0.25)} /> : null}
      </View>
      {online ? (
        <View
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={{
            position: 'absolute',
            right: round ? 0 : -2,
            [round ? 'bottom' : 'top']: round ? 0 : -2,
            width: dot,
            height: dot,
            borderRadius: round ? dot / 2 : 0,
            backgroundColor: t.colors.accent,
            borderWidth: 2,
            borderColor: backdrop ?? t.colors.bg,
          }}
        />
      ) : null}
    </View>
  );
}

