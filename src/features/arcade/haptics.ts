// Haptic taps for the moments that should feel physical: switching tabs, giving GG, starting a
// search, unlocking things. Fire-and-forget: never throws, does nothing on web.
import * as Haptics from 'expo-haptics';
import { Platform } from 'react-native';

const on = Platform.OS === 'ios' || Platform.OS === 'android';

/** A light tick (tab switch, toggle). */
export function tick(): void {
  if (on) void Haptics.selectionAsync().catch(() => undefined);
}

/** A soft bump (GG, press on a big tile). */
export function bump(strong = false): void {
  if (on) void Haptics.impactAsync(strong ? Haptics.ImpactFeedbackStyle.Medium : Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
}

/** Success (search started, badge unlocked, post sent). */
export function success(): void {
  if (on) void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
}
