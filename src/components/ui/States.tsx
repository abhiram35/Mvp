import type { ReactNode } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { fontSize, spacing, useTheme } from '../../theme';
import { Text, type IconName } from './base';
import { Button } from './Button';
import { GlyphTile, Kicker } from './decor';

// ── States ──────────────────────────────────────────────────────────────────
export function LoadingState({ label }: { label?: string }) {
  const t = useTheme();
  return (
    <View style={styles.center} accessibilityRole="progressbar" accessibilityLabel={label ?? 'Loading'}>
      <ActivityIndicator color={t.colors.primary} size="large" />
      {label ? <Text variant="kicker" style={{ marginTop: spacing.lg }}>{label}</Text> : null}
    </View>
  );
}

/**
 * Empty screen / list. A large tonal glyph tile in the theme's shape, a heading, a sentence,
 * and one action. `kicker` adds a small label above the title.
 */
export function EmptyState({
  icon = 'game-controller-outline',
  title,
  message,
  action,
  kicker,
}: {
  icon?: IconName;
  title: string;
  message?: string;
  action?: ReactNode;
  kicker?: string;
}) {
  return (
    <View style={styles.center}>
      <GlyphTile icon={icon} size={72} tone="primary" />
      {kicker ? <Kicker style={{ marginTop: spacing.lg }}>{kicker}</Kicker> : null}
      <Text variant="heading" style={{ marginTop: kicker ? spacing.xs : spacing.lg, textAlign: 'center', fontSize: fontSize.xl + 2 }} accessibilityRole="header">
        {title}
      </Text>
      {message ? <Text muted style={{ marginTop: spacing.sm, textAlign: 'center', maxWidth: 320 }}>{message}</Text> : null}
      {action ? <View style={{ marginTop: spacing.xl }}>{action}</View> : null}
    </View>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <View style={styles.center} accessibilityRole="alert">
      <GlyphTile icon="cloud-offline-outline" size={72} tone="danger" />
      <Text variant="heading" style={{ marginTop: spacing.lg, textAlign: 'center', fontSize: fontSize.xl + 2 }}>
        Couldn&apos;t load this
      </Text>
      <Text muted style={{ marginTop: spacing.sm, textAlign: 'center', maxWidth: 320 }}>{message}</Text>
      {onRetry ? (
        <View style={{ marginTop: spacing.xl }}>
          <Button title="Try again" icon="refresh" variant="secondary" onPress={onRetry} />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.xl },
});
