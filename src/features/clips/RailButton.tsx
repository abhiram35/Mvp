// Right action rail buttons over the (dark) clip media.
import { Ionicons } from '@expo/vector-icons';
import { useEffect, useRef, useState } from 'react';
import { Animated, Easing, Pressable, StyleSheet, Text as RNText, View } from 'react-native';
import type { IconName } from '../../components/ui';
import { useTheme } from '../../theme';
import { ON_MEDIA, RAIL_FILL, TEXT_SHADOW } from './ClipMedia';

export const RAIL_SIZE = 48;

export function RailButton({
  icon,
  glyph,
  label,
  count,
  onPress,
  active,
  accessibilityLabel,
  accessibilityHint,
  testID,
  pop,
  reduced,
}: {
  icon?: IconName;
  /** Bold text inside the circle instead of an icon (the "GG" button), in the theme accent. */
  glyph?: string;
  /** Text under the icon (a count or a word). */
  label?: string;
  count?: string;
  onPress: () => void;
  /** Filled with the theme's primary (my GG). */
  active?: boolean;
  accessibilityLabel: string;
  accessibilityHint?: string;
  testID?: string;
  /** Changes to this value (when it becomes true) play the pop animation. */
  pop?: boolean;
  reduced?: boolean;
}) {
  const t = useTheme();
  const scale = useState(() => new Animated.Value(1))[0];
  const burst = useState(() => new Animated.Value(0))[0];
  const prev = useRef(pop);

  useEffect(() => {
    const was = prev.current;
    prev.current = pop;
    if (!pop || was || reduced) return;
    scale.setValue(0.82);
    burst.setValue(0);
    const a = Animated.parallel([
      Animated.sequence([
        Animated.timing(scale, { toValue: 1.28, duration: 130, easing: Easing.out(Easing.quad), useNativeDriver: true }),
        Animated.spring(scale, { toValue: 1, friction: 4, tension: 160, useNativeDriver: true }),
      ]),
      Animated.timing(burst, { toValue: 1, duration: 420, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
    ]);
    a.start();
    return () => a.stop();
  }, [pop, reduced, scale, burst]);

  const radius = RAIL_SIZE / 2;
  const fg = active ? t.colors.onPrimary : ON_MEDIA;
  const text = count ?? label;

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityHint={accessibilityHint}
      testID={testID}
      accessibilityState={active === undefined ? undefined : { selected: active }}
      hitSlop={4}
      style={styles.wrap}
    >
      {({ pressed }) => (
        <>
          <View style={styles.iconBox}>
            <Animated.View
              pointerEvents="none"
              style={[
                StyleSheet.absoluteFill,
                {
                  borderRadius: radius,
                  borderWidth: 2,
                  borderColor: t.colors.primary,
                  opacity: burst.interpolate({ inputRange: [0, 0.2, 1], outputRange: [0, 0.9, 0] }),
                  transform: [{ scale: burst.interpolate({ inputRange: [0, 1], outputRange: [1, 1.7] }) }],
                },
              ]}
            />
            <Animated.View
              style={[
                styles.icon,
                {
                  borderRadius: radius,
                  backgroundColor: active ? (pressed ? t.colors.primaryPressed : t.colors.primary) : pressed ? 'rgba(255,255,255,0.22)' : RAIL_FILL,
                  transform: [{ scale }],
                },
              ]}
            >
              {glyph ? (
                <RNText style={[styles.glyph, { color: active ? t.colors.onPrimary : t.colors.primary, fontFamily: t.fonts.bodyBold }]} maxFontSizeMultiplier={1.2}>
                  {glyph}
                </RNText>
              ) : icon ? (
                <Ionicons name={icon} size={22} color={fg} />
              ) : null}
            </Animated.View>
          </View>
          {text ? (
            <RNText style={[styles.label, { fontFamily: t.fonts.bodyBold }]} numberOfLines={1} maxFontSizeMultiplier={1.3}>
              {text}
            </RNText>
          ) : null}
        </>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  wrap: { alignItems: 'center', minWidth: 48, minHeight: 48 },
  iconBox: { width: RAIL_SIZE, height: RAIL_SIZE },
  icon: { width: RAIL_SIZE, height: RAIL_SIZE, alignItems: 'center', justifyContent: 'center' },
  glyph: { fontSize: 15, letterSpacing: 0.2 },
  label: { color: ON_MEDIA, fontSize: 12, marginTop: 4, ...TEXT_SHADOW },
});
