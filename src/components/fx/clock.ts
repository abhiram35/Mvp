// Timing for the theme effects. One looping value per effect, run entirely on the UI thread
// (native driver, transform and opacity only), so it can't make the app stutter. Effects run only
// on the screen you're looking at: they stop when it loses focus and start again when it's back.
import { NavigationContext } from 'expo-router/react-navigation';
import { useContext, useEffect, useRef, useState } from 'react';
import { Animated, Easing } from 'react-native';
import { useFxOn } from './store';

function useWhileFocused(on: boolean, start: () => void, stop: () => void): void {
  const nav = useContext(NavigationContext);
  useEffect(() => {
    if (!on) return;
    // Outside a navigator (loading and sign-in shells) there's no focus to follow: just run.
    if (!nav || nav.isFocused()) start();
    const offFocus = nav?.addListener('focus', start);
    const offBlur = nav?.addListener('blur', stop);
    return () => {
      offFocus?.();
      offBlur?.();
      stop();
    };
    // start / stop only touch the animated value, which never changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nav, on]);
}

/** 0 → 1 over `total` ms, again and again. Read it with `track`. Rests at 0 while effects are off. */
export function useFxClock(total: number): Animated.Value {
  const on = useFxOn();
  const [value] = useState(() => new Animated.Value(0));
  const anim = useRef<Animated.CompositeAnimation | null>(null);
  const stop = () => {
    anim.current?.stop();
    anim.current = null;
    value.setValue(0);
  };
  const start = () => {
    stop();
    anim.current = Animated.loop(Animated.timing(value, { toValue: 1, duration: total, easing: Easing.linear, useNativeDriver: true }));
    anim.current.start();
  };
  useWhileFocused(on, start, stop);
  return value;
}

/** 0 → 1 once, every time the screen comes into view (a sign lighting up, a flower opening). Rests at 1. */
export function useFxIntro(duration: number, delay = 0): Animated.Value {
  const on = useFxOn();
  const [value] = useState(() => new Animated.Value(1));
  const anim = useRef<Animated.CompositeAnimation | null>(null);
  const stop = () => {
    anim.current?.stop();
    anim.current = null;
    value.setValue(1);
  };
  const start = () => {
    stop();
    value.setValue(0);
    anim.current = Animated.timing(value, { toValue: 1, duration, delay, easing: Easing.linear, useNativeDriver: true });
    anim.current.start();
  };
  useWhileFocused(on, start, stop);
  return value;
}

type Stops<T> = readonly (readonly [ms: number, value: T])[];

/** Keyframes in milliseconds for a clock of `total` ms: `track(v, 5000, [[0, 0], [80, 1], [400, 0]])`. */
export function track<T extends number | string>(v: Animated.Value, total: number, stops: Stops<T>): Animated.AnimatedInterpolation<T> {
  return v.interpolate({
    inputRange: stops.map(([ms]) => ms / total),
    outputRange: stops.map(([, x]) => x) as never,
    extrapolate: 'clamp',
  }) as Animated.AnimatedInterpolation<T>;
}
