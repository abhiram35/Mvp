// A Pressable that squashes a little under the finger and springs back (native driver,
// transform only), with an optional haptic. Reduce Motion: no squash.
import { useState, type ReactNode } from 'react';
import { Animated, Pressable, type PressableProps, type StyleProp, type ViewStyle } from 'react-native';
import { useReducedMotion } from '../duo/motion';
import { bump, tick } from './haptics';

export function PressScale({
  children,
  style,
  containerStyle,
  scaleTo = 0.96,
  haptic = 'bump',
  onPress,
  ...rest
}: Omit<PressableProps, 'style' | 'children'> & {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  /** For the outer Pressable (flex in a row). */
  containerStyle?: StyleProp<ViewStyle>;
  scaleTo?: number;
  haptic?: 'bump' | 'tick' | null;
}) {
  const reduced = useReducedMotion();
  const [scale] = useState(() => new Animated.Value(1));
  const to = (v: number) =>
    Animated.spring(scale, { toValue: v, useNativeDriver: true, speed: 40, bounciness: v === 1 ? 8 : 0 }).start();
  return (
    <Pressable
      {...rest}
      style={containerStyle}
      onPressIn={(e) => {
        if (!reduced) to(scaleTo);
        rest.onPressIn?.(e);
      }}
      onPressOut={(e) => {
        if (!reduced) to(1);
        rest.onPressOut?.(e);
      }}
      onPress={(e) => {
        if (haptic === 'bump') bump();
        else if (haptic === 'tick') tick();
        onPress?.(e);
      }}
    >
      <Animated.View style={[style, { transform: [{ scale }] }]}>{children}</Animated.View>
    </Pressable>
  );
}
