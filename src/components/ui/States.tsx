import { useEffect, useState, type ReactNode } from 'react';
import { ActivityIndicator, Animated, Easing, StyleSheet, View } from 'react-native';
import { useReducedMotion } from '../../features/duo/motion';
import { fontSize, spacing, useTheme } from '../../theme';
import { Text, type IconName } from './base';
import { Button } from './Button';
import { GlyphTile, Kicker } from './decor';

// ── States ──────────────────────────────────────────────────────────────────
const BAR_COUNT = 4;

/**
 * A HUD-style loader: four bars bouncing like an audio meter in the primary colour (native driver,
 * transform only). With Reduce Motion on it's the platform spinner instead.
 */
export function HudLoader({ size = 28 }: { size?: number }) {
  const t = useTheme();
  const reduced = useReducedMotion();
  const [anim] = useState(() => Array.from({ length: BAR_COUNT }, () => new Animated.Value(0.35)));
  useEffect(() => {
    if (reduced) return;
    const loops = anim.map((v, i) =>
      Animated.loop(
        Animated.sequence([
          Animated.delay(i * 110),
          Animated.timing(v, { toValue: 1, duration: 320, easing: Easing.out(Easing.quad), useNativeDriver: true }),
          Animated.timing(v, { toValue: 0.35, duration: 320, easing: Easing.in(Easing.quad), useNativeDriver: true }),
          Animated.delay((BAR_COUNT - 1 - i) * 110),
        ]),
      ),
    );
    loops.forEach((l) => l.start());
    return () => loops.forEach((l) => l.stop());
  }, [anim, reduced]);
  if (reduced) return <ActivityIndicator color={t.colors.primary} size="large" />;
  const w = Math.max(3, Math.round(size / 7));
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: w, height: size }}>
      {anim.map((v, i) => (
        <Animated.View
          key={i}
          style={{ width: w, height: size, borderRadius: w / 2, backgroundColor: t.colors.primary, transform: [{ scaleY: v }] }}
        />
      ))}
    </View>
  );
}

export function LoadingState({ label }: { label?: string }) {
  return (
    <View style={styles.center} accessibilityRole="progressbar" accessibilityLabel={label ?? 'Loading'}>
      <HudLoader />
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
