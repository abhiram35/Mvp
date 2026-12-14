import { Ionicons } from '@expo/vector-icons';
import type { BottomTabBarButtonProps } from 'expo-router/js-tabs';
import { PlatformPressable } from 'expo-router/react-navigation';
import { createContext, useContext } from 'react';
import { StyleSheet, Text as RNText, View } from 'react-native';
import { Badge, type IconName } from '../../components/ui';
import { scriptTextStyle, useLanguage, useT } from '../../lib/i18n';
import { useDesign, useTheme, type TabBarTokens } from '../../theme';

/** Height of the tab bar above the bottom safe-area inset: 24px icon + 12px label + padding (room for Hindi). */
export const BAR_HEIGHT = 64;
/** @deprecated The raised hexagon is gone; there is no strip above the bar any more. */
export const PLAY_RAISE = 0;

// ── Bar tone ────────────────────────────────────────────────────────────────
/**
 * Tab bar tones: 'default' is the theme background with a hairline top border; 'video' is a
 * solid dark bar (no border) for screens that are full-bleed video.
 */
export type BarTone = 'default' | 'video';

/**
 * Routes whose screen is full-bleed video, so the bar turns solid dark there. To give another
 * tab the dark bar, add its route name (file name in src/app/(tabs)) here.
 */
export const VIDEO_BAR_ROUTES: readonly string[] = ['index'];

export const barToneFor = (routeName: string): BarTone => (VIDEO_BAR_ROUTES.includes(routeName) ? 'video' : 'default');

/** Provided by the tab layout around the bar so each tab button knows the bar's tone. */
export const BarToneContext = createContext<BarTone>('default');

/** Colours of a tone for the active theme. */
export function useBarTokens(tone: BarTone): TabBarTokens {
  const d = useDesign();
  return tone === 'video' ? d.tabBarVideo : d.tabBar;
}

// ── Tab button ──────────────────────────────────────────────────────────────
/**
 * One plain tab: 24px stroke icon over a 12px label. Selected = ink + bold, unselected = muted
 * ink (both ≥ 4.5:1 on the bar). Optional count badge (accent). At least 48pt tall.
 * The label shrinks a little instead of clipping (Hindi is wider and taller); Devanagari gets
 * no letter-spacing and a roomy line height.
 */
export function BarTab({
  icon,
  label,
  badge = 0,
  a11yLabel,
  accessibilityState,
  style,
  children,
  ...rest
}: BottomTabBarButtonProps & { icon: IconName; label: string; badge?: number; a11yLabel?: string }) {
  const t = useTheme();
  const lang = useLanguage();
  const tokens = useBarTokens(useContext(BarToneContext));
  const focused = !!accessibilityState?.selected;
  const color = focused ? tokens.active : tokens.inactive;
  return (
    <PlatformPressable
      {...rest}
      accessibilityRole="tab"
      accessibilityLabel={a11yLabel ?? label}
      accessibilityState={{ selected: focused }}
      style={[style, s.button]}
    >
      <View style={s.iconWrap}>
        <Ionicons name={icon} size={24} color={color} />
        {badge > 0 ? (
          <View style={s.badge} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            <Badge count={badge} style={s.badgeBox} />
          </View>
        ) : null}
      </View>
      <RNText
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.75}
        maxFontSizeMultiplier={1.3}
        style={[{ color, fontFamily: focused ? t.fonts.bodyBold : t.fonts.bodyMedium, fontSize: 12, lineHeight: 16, marginTop: 4, textAlign: 'center', maxWidth: '100%' }, scriptTextStyle(lang, 12)]}
      >
        {label}
      </RNText>
    </PlatformPressable>
  );
}

/**
 * The Play tab: same plain tab as the others (controller icon), with the pending party-invite
 * count as a badge. Its accessibility label ("Play: find a duo") is matched by the e2e flows.
 */
export function PlayTabButton({ badge = 0, ...props }: BottomTabBarButtonProps & { badge?: number }) {
  const T = useT();
  return (
    <BarTab
      {...props}
      icon="game-controller-outline"
      label={T('tab.play')}
      badge={badge}
      a11yLabel={badge > 0 ? T('tab.playInvitesA11y', { count: badge }) : T('tab.playA11y')}
    />
  );
}

const s = StyleSheet.create({
  button: { flex: 1, alignItems: 'center', justifyContent: 'center', minHeight: 48, paddingHorizontal: 4 },
  iconWrap: { alignItems: 'center', justifyContent: 'center' },
  badge: { position: 'absolute', top: -6, left: 14 },
  badgeBox: { minWidth: 18, height: 18, borderRadius: 9, paddingHorizontal: 4 },
});
