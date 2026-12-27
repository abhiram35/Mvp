// Content that springs into place when it first appears, one after another (`index`). With
// effects off it's simply there.
import { useEffect, useState, type ReactNode } from 'react';
import { Animated, type StyleProp, type ViewStyle } from 'react-native';
import { useFxOn } from './store';

export function PopIn({ index = 0, children, style }: { index?: number; children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const on = useFxOn();
  const [v] = useState(() => new Animated.Value(on ? 0 : 1));
  useEffect(() => {
    if (!on) {
      v.setValue(1);
      return;
    }
    const a = Animated.spring(v, { toValue: 1, delay: 40 + index * 55, speed: 14, bounciness: 9, useNativeDriver: true });
    a.start();
    // Never leave content half hidden if the spring is cut short.
    return () => {
      a.stop();
      v.setValue(1);
    };
  }, [index, on, v]);
  return (
    <Animated.View
      style={[
        style,
        {
          opacity: v.interpolate({ inputRange: [0, 0.6, 1], outputRange: [0, 1, 1], extrapolate: 'clamp' }),
          transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [18, 0] }) }, { scale: v.interpolate({ inputRange: [0, 1], outputRange: [0.94, 1] }) }],
        },
      ]}
    >
      {children}
    </Animated.View>
  );
}
