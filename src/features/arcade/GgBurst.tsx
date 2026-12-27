// The little celebration when you give a GG, in the theme's own style: neon sparks, a shooter's
// hit marker, a burst of petals, or a cut of light. Mount it inside the button (position relative)
// and change `fire` to play it. Native driver, transform and opacity only; nothing is drawn while
// idle, or with effects off.
import { useEffect, useRef, useState } from 'react';
import { Animated, Easing, StyleSheet, View } from 'react-native';
import { Petal, Slash } from '../../components/fx/art';
import { useFxOn } from '../../components/fx/store';
import { useTheme } from '../../theme';

const EIGHT = Array.from({ length: 8 }, (_, i) => {
  const a = (Math.PI / 4) * i + Math.PI / 8;
  return { x: Math.cos(a), y: Math.sin(a), turn: (a * 180) / Math.PI, far: i % 2 === 0 ? 30 : 22, size: i % 2 === 0 ? 6 : 4 };
});
const CORNERS = [45, 135, 225, 315] as const;
const LENGTH = { neon: 560, tracers: 460, blossom: 900, slash: 520 } as const;

export function GgBurst({ fire }: { fire: number }) {
  const t = useTheme();
  const on = useFxOn();
  const [p] = useState(() => new Animated.Value(0));
  const seen = useRef(fire);
  const { fx, second } = t.look;
  useEffect(() => {
    if (fire === seen.current) return;
    seen.current = fire;
    if (!on) return;
    p.setValue(0);
    Animated.timing(p, { toValue: 1, duration: LENGTH[fx], easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  }, [fire, fx, on, p]);
  if (fire === 0 || !on) return null;
  const mix = (from: number, to: number) => p.interpolate({ inputRange: [0, 1], outputRange: [from, to] });
  const opacity = p.interpolate({ inputRange: [0, 0.05, 0.6, 1], outputRange: [0, 1, 1, 0] });
  return (
    <View pointerEvents="none" style={s.wrap} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {fx === 'tracers' ? (
        // Four ticks that snap outwards from the centre: a hit marker.
        CORNERS.map((a) => (
          <View key={a} style={{ position: 'absolute', transform: [{ rotate: `${a}deg` }] }}>
            <Animated.View
              style={{
                width: 13,
                height: 3,
                borderRadius: 1.5,
                backgroundColor: t.colors.text,
                opacity: p.interpolate({ inputRange: [0, 0.02, 0.6, 1], outputRange: [0, 1, 1, 0] }),
                transform: [{ translateX: p.interpolate({ inputRange: [0, 0.4, 1], outputRange: [9, 22, 24] }) }],
              }}
            />
          </View>
        ))
      ) : fx === 'slash' ? (
        <Animated.View style={{ position: 'absolute', opacity, transform: [{ translateX: mix(-22, 4) }, { translateY: mix(16, -3) }, { scale: mix(0.5, 1.1) }] }}>
          <Slash width={76} color={t.colors.primary} />
        </Animated.View>
      ) : (
        <>
          {fx === 'neon' ? <Animated.View style={[s.ring, { borderColor: t.colors.primary, opacity, transform: [{ scale: mix(0.4, 1.5) }] }]} /> : null}
          {EIGHT.map((k, i) => {
            const petal = fx === 'blossom';
            const far = petal ? k.far * 1.35 : k.far;
            return (
              <Animated.View
                key={i}
                style={[
                  { position: 'absolute', opacity },
                  petal ? null : { width: k.size, height: k.size, borderRadius: k.size / 2, backgroundColor: [t.colors.primary, second, t.colors.warning][i % 3] },
                  {
                    transform: [
                      { translateX: mix(0, k.x * far) },
                      // Petals fly out, then sink.
                      { translateY: petal ? p.interpolate({ inputRange: [0, 0.6, 1], outputRange: [0, k.y * far * 0.8, k.y * far + 12] }) : mix(0, k.y * far) },
                      { rotate: p.interpolate({ inputRange: [0, 1], outputRange: [`${k.turn + 90}deg`, `${k.turn + 90 + (petal ? 160 : 0)}deg`] }) },
                      { scale: p.interpolate({ inputRange: [0, 0.6, 1], outputRange: [0.5, 1, petal ? 0.8 : 0.3] }) },
                    ],
                  },
                ]}
              >
                {petal ? <Petal size={12} color={i % 2 ? '#FFA3C4' : '#FF7FAE'} /> : null}
              </Animated.View>
            );
          })}
        </>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
  ring: { position: 'absolute', width: 40, height: 40, borderRadius: 20, borderWidth: 2 },
});
