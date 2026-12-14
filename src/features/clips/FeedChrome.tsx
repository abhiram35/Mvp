// Night clips feed chrome: the top bar (post, feed switch, search) and the centred
// loading / message states. Always dark (it sits on video), accent + fonts from the theme.
import { Ionicons } from '@expo/vector-icons';
import { memo, useEffect, useState, type ReactNode } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text as RNText, View } from 'react-native';
import { getOnline, subscribeOnline } from '../../lib/network';
import { useT } from '../../lib/i18n';
import { spacing, useTheme } from '../../theme';
import { ON_MEDIA, ON_MEDIA_MUTED, TEXT_SHADOW } from './ClipMedia';
import { CLIP_FEEDS } from './logic';
import type { ClipFeed } from './types';

/** 44pt square icon button (post, search). */
export function TopIconButton({ icon, label, onPress, testID }: { icon: 'add' | 'search'; label: string; onPress: () => void; testID?: string }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      testID={testID}
      style={({ pressed }) => [styles.iconBtn, pressed && { backgroundColor: 'rgba(255,255,255,0.12)' }]}
    >
      <Ionicons name={icon} size={icon === 'add' ? 26 : 22} color={ON_MEDIA} />
    </Pressable>
  );
}

/** "Squad · For you · Cups": selected = bold ink + 2px accent underline, others 70% ink. */
export const FeedSwitch = memo(function FeedSwitch({ value, onChange }: { value: ClipFeed; onChange: (f: ClipFeed) => void }) {
  const t = useTheme();
  const T = useT();
  return (
    <View style={styles.switch} accessibilityRole="tablist" accessibilityLabel={T('clips.feedsA11y')}>
      {CLIP_FEEDS.map((f) => {
        const selected = f.value === value;
        return (
          <Pressable
            key={f.value}
            onPress={() => onChange(f.value)}
            accessibilityRole="tab"
            accessibilityLabel={T(`clips.feed.${f.value}` as const)}
            accessibilityState={{ selected }}
            hitSlop={{ left: 6, right: 6 }}
            style={styles.tab}
          >
            <RNText
              numberOfLines={1}
              maxFontSizeMultiplier={1.25}
              style={[
                styles.tabText,
                { fontFamily: selected ? t.fonts.bodyBold : t.fonts.bodyMedium, color: selected ? ON_MEDIA : 'rgba(242,239,232,0.7)' },
                selected && { fontWeight: '700' },
              ]}
            >
              {T(`clips.feed.${f.value}` as const)}
            </RNText>
            <View style={[styles.underline, selected && { backgroundColor: t.colors.primary }]} />
          </Pressable>
        );
      })}
    </View>
  );
});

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
  switch: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 22 },
  tab: { minHeight: 44, justifyContent: 'center', alignItems: 'center' },
  tabText: { fontSize: 16, paddingVertical: 8, ...TEXT_SHADOW },
  underline: { height: 2, alignSelf: 'stretch', backgroundColor: 'transparent' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.xl },
  title: { color: ON_MEDIA, fontSize: 22, textAlign: 'center', marginTop: spacing.lg },
  message: { color: ON_MEDIA_MUTED, fontSize: 15, lineHeight: 21, textAlign: 'center', marginTop: spacing.sm, maxWidth: 320 },
  action: { minHeight: 48, borderRadius: 24, paddingHorizontal: spacing.xl, marginTop: spacing.xl, flexDirection: 'row', alignItems: 'center', justifyContent: 'center' },
  actionText: { fontSize: 16, textAlign: 'center' },
});
