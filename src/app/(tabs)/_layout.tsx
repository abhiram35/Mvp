import { Ionicons } from '@expo/vector-icons';
import { Tabs } from 'expo-router/js-tabs';
import { StyleSheet, Text as RNText, View } from 'react-native';
import type { IconName } from '../../components/ui';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BAR_HEIGHT, BarTabButton, PLAY_RAISE, PlayTabButton } from '../../features/lobby/PlayTabButton';
import { tabTestId } from '../../features/lobby/playRoutes';
import { usePendingPartyInvites } from '../../features/lobby/usePlayBadge';
import { BannedBanner, BannedBannerHost } from '../../features/moderation/BannedBanner';
import { scriptTextStyle, useLanguage, useT } from '../../lib/i18n';
import { ensureContrast, mixHex, useDesign, useTheme } from '../../theme';

/**
 * Tab icon with the theme's active marker above it: a skewed red slash (Protocol), a flat gold
 * bar (Defuse), a red seal dot (Ronin). Outline icon when inactive, filled when active.
 */
function TabIcon({ name, focused, color }: { name: string; focused: boolean; color: string }) {
  const t = useTheme();
  const d = useDesign();
  const icon = (focused ? name : `${name}-outline`) as IconName;
  const marker =
    d.lang.header === 'ink'
      ? { width: 5, height: 5, borderRadius: 3 }
      : d.lang.header === 'hud'
        ? { width: 18, height: 2 }
        : { width: 14, height: 3, transform: [{ skewX: '-20deg' }] };
  return (
    <View style={{ alignItems: 'center' }}>
      <View style={[marker, { backgroundColor: t.colors.primary, opacity: focused ? 1 : 0, marginBottom: 3 }]} />
      <Ionicons name={icon} color={color} size={22} />
    </View>
  );
}

/**
 * Tab label: one line that shrinks a little instead of clipping (Hindi labels are wider and
 * taller, and system font scaling can enlarge them). Devanagari gets no letter-spacing.
 */
function TabLabel({ text, color }: { text: string; color: string }) {
  const t = useTheme();
  const lang = useLanguage();
  return (
    <RNText
      numberOfLines={1}
      adjustsFontSizeToFit
      minimumFontScale={0.75}
      maxFontSizeMultiplier={1.3}
      style={[
        { color, fontFamily: t.fonts.heading, fontSize: 12, letterSpacing: t.shape.headingLetterSpacing, marginTop: 2, textAlign: 'center', maxWidth: '100%' },
        scriptTextStyle(lang, 12),
      ]}
    >
      {text}
    </RNText>
  );
}

export default function TabsLayout() {
  const t = useTheme();
  const d = useDesign();
  const T = useT();
  const insets = useSafeAreaInsets();
  const partyInvites = usePendingPartyInvites();
  // Protocol keeps its navy command bar; other themes sit the bar one tone below the page.
  const onPanelBar = t.id === 'protocol';
  const barBg = onPanelBar ? t.colors.panel : t.dark ? d.surface.sunken : d.surface.raised;
  const active = onPanelBar ? t.colors.onPanel : t.colors.text;
  const inactive = onPanelBar ? ensureContrast(mixHex(t.colors.onPanel, t.colors.panel, 0.4), [t.colors.panel], 4.5) : ensureContrast(t.colors.textMuted, [barBg], 4.5);
  const label = (text: string) => (t.shape.headingUppercase ? text.toUpperCase() : text);
  const tabLabel = (text: string) =>
    function TabLabelRenderer({ color }: { color: unknown }) {
      return <TabLabel text={label(text)} color={String(color)} />;
    };
  return (
    <View style={{ flex: 1, backgroundColor: t.colors.bg }}>
      {/* Banned players see this above every tab (renders nothing otherwise). It pads the top
          safe area itself; tab screens' SafeAreaViews then only pad what still overlaps. */}
      <BannedBanner safeArea force />
      <BannedBannerHost>
        <Tabs
          screenOptions={{
            headerShown: false,
            // The bar is PLAY_RAISE taller than it looks: a transparent strip on top holds the
            // raised hexagon inside the bar's bounds (Android ignores touches outside them).
            // It floats over the screens (position absolute) so the strip shows the screen
            // behind it; each scene is padded by the visible bar height instead. Normal tabs
            // use BarTabButton, which only takes touches in the visible part.
            tabBarStyle: {
              position: 'absolute',
              height: BAR_HEIGHT + insets.bottom + PLAY_RAISE,
              paddingBottom: insets.bottom,
              backgroundColor: 'transparent',
              borderTopWidth: 0,
              elevation: 0,
              overflow: 'visible',
            },
            tabBarBackground: () => (
              <View
                pointerEvents="none"
                style={{
                  position: 'absolute',
                  left: 0,
                  right: 0,
                  bottom: 0,
                  top: PLAY_RAISE,
                  backgroundColor: barBg,
                  borderTopColor: onPanelBar ? t.colors.panel : d.hairline,
                  borderTopWidth: StyleSheet.hairlineWidth,
                }}
              />
            ),
            sceneStyle: { paddingBottom: BAR_HEIGHT + insets.bottom },
            tabBarButton: (props) => <BarTabButton {...props} />,
            tabBarActiveTintColor: active,
            tabBarInactiveTintColor: inactive,
            tabBarIconStyle: { marginTop: 2 },
          }}
        >
          {/* Clips feed (opens first) */}
          <Tabs.Screen
            name="index"
            options={{ tabBarButtonTestID: tabTestId('index'), title: label(T('tab.clips')), tabBarLabel: tabLabel(T('tab.clips')), tabBarIcon: ({ color, focused }) => <TabIcon name="film" focused={focused} color={String(color)} /> }}
          />
          {/* PLAY hub: Lobby (party) · Duo finder · Compete (scrims, cups, lobbies, teams), behind a raised hexagon button */}
          <Tabs.Screen
            name="play"
            options={{
              title: label(T('tab.play')),
              tabBarButtonTestID: tabTestId('play'),
              tabBarAccessibilityLabel: partyInvites > 0 ? T('tab.playInvitesA11y', { count: partyInvites }) : T('tab.playA11y'),
              tabBarButton: (props) => <PlayTabButton {...props} barBg={barBg} badge={partyInvites} />,
            }}
          />
          {/* Community: takes (opinions) and questions; the theme can rename it (Scrolls) */}
          <Tabs.Screen
            name="community"
            options={{
              tabBarButtonTestID: tabTestId('community'),
              title: label(T('tab.community', { community: t.words.community })),
              tabBarLabel: tabLabel(T('tab.community', { community: t.words.community })),
              tabBarIcon: ({ color, focused }) => <TabIcon name="newspaper" focused={focused} color={String(color)} />,
            }}
          />
          <Tabs.Screen
            name="profile"
            options={{ tabBarButtonTestID: tabTestId('profile'), title: label(T('tab.me')), tabBarLabel: tabLabel(T('tab.me')), tabBarIcon: ({ color, focused }) => <TabIcon name="person-circle" focused={focused} color={String(color)} /> }}
          />
          {/* Old tab routes, kept as hidden redirects into the Play hub (deep links, notifications, e2e). */}
          <Tabs.Screen name="lobby" options={{ href: null }} />
          <Tabs.Screen name="squad" options={{ href: null }} />
          <Tabs.Screen name="duo" options={{ href: null }} />
        </Tabs>
      </BannedBannerHost>
    </View>
  );
}
