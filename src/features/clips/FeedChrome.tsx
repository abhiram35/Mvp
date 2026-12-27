// Night clips feed chrome: the top bar (post, title, search) and the centred
// loading / message states. Always dark (it sits on video), accent + fonts from the theme.
import { Ionicons } from '@expo/vector-icons';
import { useEffect, useState, type ReactNode } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text as RNText, View } from 'react-native';
import { getOnline, subscribeOnline } from '../../lib/network';
import { useT } from '../../lib/i18n';
import { spacing, useTheme } from '../../theme';
import { ON_MEDIA, ON_MEDIA_MUTED, TEXT_SHADOW } from './ClipMedia';

/** 44pt square icon button (post, search, messages), with an optional unread count. */
export function TopIconButton({
  icon,
  label,
  onPress,
  testID,
  badge,
}: {
  icon: 'add' | 'search' | 'paper-plane-outline';
  label: string;
  onPress: () => void;
  testID?: string;
  badge?: number;
}) {
  const t = useTheme();
  const count = badge && badge > 0 ? badge : 0;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={count > 0 ? `${label}, ${count} unread` : label}
      testID={testID}
      style={({ pressed }) => [styles.iconBtn, pressed && { backgroundColor: 'rgba(255,255,255,0.12)' }]}
    >
      <Ionicons name={icon} size={icon === 'add' ? 26 : 22} color={ON_MEDIA} />
      {count > 0 ? (
        <View style={[styles.badge, { backgroundColor: t.colors.danger }]} pointerEvents="none">
          <RNText style={[styles.badgeText, { fontFamily: t.fonts.bodyBold }]} maxFontSizeMultiplier={1.2}>
            {count > 9 ? '9+' : count}
          </RNText>
        </View>
      ) : null}
    </Pressable>
  );
}

/** The feed's title in the top bar ("Clips"): one feed, no switch. */
/** "Clips", or "CS2 clips" in a Game Space; tapping it switches between the game and all games. */
export function FeedTitle({ label, onPress, hint }: { label?: string; onPress?: () => void; hint?: string } = {}) {
  const t = useTheme();
  const T = useT();
  const text = (
    <RNText
      accessibilityRole="header"
      numberOfLines={1}
      maxFontSizeMultiplier={1.25}
      style={[styles.feedTitle, { fontFamily: t.fonts.heading }]}
    >
      {label ?? T('tab.clips')}
      {onPress ? ' ▾' : ''}
    </RNText>
  );
  if (!onPress) return text;
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityHint={hint} hitSlop={8} style={{ flexShrink: 1 }}>
      {text}
    </Pressable>
  );
}

/** Whether the device is online (NetInfo, app-wide subscription). */
export function useOnline(): boolean {
  const [online, setOnline] = useState(getOnline);
  useEffect(() => subscribeOnline(setOnline), []);
  return online;
}

/** Full-area centred state on the dark base: loading spinner. */
export function FeedLoading({ label }: { label: string }) {
  const t = useTheme();
  return (
    <View style={styles.center} accessibilityRole="progressbar" accessibilityLabel={label}>
      <ActivityIndicator color={t.colors.primary} size="large" />
      <RNText style={[styles.message, { fontFamily: t.fonts.body, marginTop: spacing.lg }]}>{label}</RNText>
    </View>
  );
}

/** Centred title + sentence + exactly one action (empty, error, offline). */
export function FeedMessage({
  icon,
  title,
  message,
  actionLabel,
  onAction,
  actionIcon,
  alert,
  extra,
}: {
  icon: 'film-outline' | 'cloud-offline-outline';
  title: string;
  message?: string;
  actionLabel: string;
  onAction: () => void;
  actionIcon?: 'add' | 'refresh';
  alert?: boolean;
  extra?: ReactNode;
}) {
  const t = useTheme();
  return (
    <View style={styles.center} accessibilityRole={alert ? 'alert' : undefined}>
      {extra}
      <Ionicons name={icon} size={40} color={ON_MEDIA_MUTED} />
      <RNText accessibilityRole="header" style={[styles.title, { fontFamily: t.fonts.heading }]}>
        {title}
      </RNText>
      {message ? <RNText style={[styles.message, { fontFamily: t.fonts.body }]}>{message}</RNText> : null}
      <Pressable
        onPress={onAction}
        accessibilityRole="button"
        accessibilityLabel={actionLabel}
        style={({ pressed }) => [styles.action, { backgroundColor: pressed ? t.colors.primaryPressed : t.colors.primary }]}
      >
        {actionIcon ? <Ionicons name={actionIcon} size={18} color={t.colors.onPrimary} style={{ marginRight: spacing.xs }} /> : null}
        <RNText numberOfLines={2} style={[styles.actionText, { color: t.colors.onPrimary, fontFamily: t.fonts.bodyBold }]}>
          {actionLabel}
        </RNText>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  iconBtn: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  badge: {
    position: 'absolute',
    top: 4,
    right: 2,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    paddingHorizontal: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: { color: '#fff', fontSize: 11, lineHeight: 14 },
  feedTitle: { color: ON_MEDIA, fontSize: 20, ...TEXT_SHADOW },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.xl },
  title: { color: ON_MEDIA, fontSize: 22, textAlign: 'center', marginTop: spacing.lg },
  message: { color: ON_MEDIA_MUTED, fontSize: 15, lineHeight: 21, textAlign: 'center', marginTop: spacing.sm, maxWidth: 320 },
  action: { minHeight: 48, borderRadius: 24, paddingHorizontal: spacing.xl, marginTop: spacing.xl, flexDirection: 'row', alignItems: 'center', justifyContent: 'center' },
  actionText: { fontSize: 16, textAlign: 'center' },
});
