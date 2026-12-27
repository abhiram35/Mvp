// Level + XP, like a battle pass bar: "LV 3" chip, a bar that fills up when it appears, the XP
// numbers, and what's left to the next level. Reduce Motion: drawn full straight away.
import { useEffect, useState } from 'react';
import { Animated, Easing, StyleSheet, View } from 'react-native';
import { GradientFill, Text } from '../../components/ui';
import { fontSize, spacing, useDesign, useTheme } from '../../theme';
import { useReducedMotion } from '../duo/motion';

export function XpBar({ level, into, need }: { level: number; into: number; need: number }) {
  const t = useTheme();
  const d = useDesign();
  const reduced = useReducedMotion();
  const target = need > 0 ? Math.max(0, Math.min(1, into / need)) : 0;
  // A full-width bar slides in from the left behind the track's rounded clip (native driver), so
  // its end stays round and it needs the track's width first.
  const [width, setWidth] = useState(0);
  const [fill] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (width === 0) return;
    if (reduced) {
      fill.setValue(target);
      return;
    }
    const anim = Animated.timing(fill, { toValue: target, duration: 900, delay: 150, easing: Easing.out(Easing.cubic), useNativeDriver: true });
    anim.start();
    return () => anim.stop();
  }, [fill, target, reduced, width]);
  const left = Math.max(0, need - into);
  return (
    <View
      style={s.wrap}
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={`Level ${level}. ${into} of ${need} XP. ${left} XP to level ${level + 1}.`}
      accessibilityValue={{ min: 0, max: need, now: into }}
    >
      <View style={s.row}>
        <View style={[s.chip, { backgroundColor: t.colors.primary, borderRadius: Math.min(8, t.look.button) }]}>
          <Text style={{ color: t.colors.onPrimary, fontFamily: t.fonts.heading, fontSize: fontSize.sm, letterSpacing: 0.6 }}>{`LV ${level}`}</Text>
        </View>
        <View style={[s.track, { backgroundColor: d.surface.high }]} onLayout={(e) => setWidth(Math.round(e.nativeEvent.layout.width))}>
          {width > 0 ? (
            <Animated.View
              style={[
                s.fill,
                { width, backgroundColor: t.colors.primary, transform: [{ translateX: fill.interpolate({ inputRange: [0, 1], outputRange: [-width, 0] }) }] },
              ]}
            >
              {d.fill[0] !== d.fill[1] ? <GradientFill from={d.fill[0]} to={d.fill[1]} direction="horizontal" /> : null}
            </Animated.View>
          ) : null}
          {/* Segment ticks, like a battle pass. */}
          {[0.25, 0.5, 0.75].map((x) => (
            <View key={x} style={[s.tick, { left: `${x * 100}%`, backgroundColor: t.colors.bg }]} />
          ))}
        </View>
        <Text style={{ fontFamily: t.fonts.heading, fontSize: fontSize.sm, color: t.colors.textMuted, letterSpacing: 0.3 }}>{`LV ${level + 1}`}</Text>
      </View>
      <Text variant="caption" style={{ color: t.colors.textMuted }}>
        {`${into} / ${need} XP · ${left} XP to level ${level + 1}`}
      </Text>
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { gap: 6 },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  chip: { minHeight: 24, paddingHorizontal: 8, justifyContent: 'center' },
  track: { flex: 1, height: 10, borderRadius: 5, overflow: 'hidden' },
  fill: { position: 'absolute', left: 0, top: 0, bottom: 0, borderRadius: 5, overflow: 'hidden' },
  tick: { position: 'absolute', top: 0, bottom: 0, width: 2 },
});
