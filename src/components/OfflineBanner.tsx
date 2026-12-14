import { Ionicons } from '@expo/vector-icons';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useIsOnline } from '../lib/hooks';
import { fontSize, spacing, useTheme } from '../theme';
import { Text } from './ui';

export const OFFLINE_MESSAGE = "You're offline — we'll retry when you're back";

/** App-wide strip shown while the device has no connection. Renders nothing when online. */
export function OfflineBanner() {
  const online = useIsOnline();
  const t = useTheme();
  const insets = useSafeAreaInsets();
  if (online) return null;
  return (
    <View
      accessible
      accessibilityRole="alert"
      accessibilityLiveRegion="polite"
      accessibilityLabel={OFFLINE_MESSAGE}
      style={[s.bar, { backgroundColor: t.colors.surfaceRaised, borderBottomColor: t.colors.border, paddingTop: insets.top + spacing.xs }]}
    >
      <Ionicons name="cloud-offline-outline" size={16} color={t.colors.warning} />
      <Text style={{ fontSize: fontSize.sm, color: t.colors.text }}>{OFFLINE_MESSAGE}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingBottom: spacing.xs,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
});
