import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { Text as RNText, View, type ViewStyle } from 'react-native';
import { useDesign, useTheme } from '../../theme';
import type { IconName } from './base';
import { reachableUrl } from '../../lib/reachableUrl';

const API_BASE = process.env.EXPO_PUBLIC_SUPABASE_URL ?? '';

// ── Avatar ──────────────────────────────────────────────────────────────────
/**
 * Always a plain circle: photo, or initials / icon on a tonal fill. No rings, no notches.
 * Photos go through expo-image: cached in memory and on disk and decoded at the size shown, so
 * long lists of avatars scroll without re-decoding full-size pictures.
 */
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
  /** Colour behind the avatar, used for the presence dot's cut-out ring (pass t.colors.panel on dark panels). */
  backdrop?: string;
  /** Small presence dot at the bottom-right. */
  online?: boolean;
}) {
  const t = useTheme();
  const d = useDesign();
  const initials = (name ?? '?').trim().slice(0, 2).toUpperCase();
  const box: ViewStyle = {
    width: size,
    height: size,
    borderRadius: size / 2,
    backgroundColor: highlight ? t.colors.primary : d.chip.bg,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  };
  const dot = Math.max(10, Math.round(size * 0.24));
  return (
    <View style={{ width: size, height: size }}>
      <View style={box}>
        {uri ? (
          <Image
            source={{ uri: reachableUrl(uri, API_BASE) ?? uri }}
            style={{ width: size, height: size }}
            contentFit="cover"
            cachePolicy="memory-disk"
            recyclingKey={uri}
            transition={0}
            accessibilityIgnoresInvertColors
          />
        ) : icon ? (
          <Ionicons name={icon} size={size * 0.5} color={highlight ? t.colors.onPrimary : t.colors.text} />
        ) : (
          <RNText style={{ color: highlight ? t.colors.onPrimary : t.colors.text, fontFamily: t.fonts.heading, fontSize: size * 0.4 }}>{initials}</RNText>
        )}
      </View>
      {online ? (
        <View
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={{
            position: 'absolute',
            right: 0,
            bottom: 0,
            width: dot,
            height: dot,
            borderRadius: dot / 2,
            backgroundColor: t.colors.accent,
            borderWidth: 2,
            borderColor: backdrop ?? t.colors.bg,
          }}
        />
      ) : null}
    </View>
  );
}
