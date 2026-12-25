import { Tabs, BottomTabBar } from 'expo-router/js-tabs';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ConsentBanner } from '../../features/age/ConsentGate';
import { BAR_HEIGHT, BarTab, BarToneContext, barToneFor, PlayTabButton } from '../../features/lobby/PlayTabButton';
import { tabTestId } from '../../features/lobby/playRoutes';
import { usePendingPartyInvites } from '../../features/lobby/usePlayBadge';
import { BannedBanner, BannedBannerHost } from '../../features/moderation/BannedBanner';
import { useT } from '../../lib/i18n';
import { useDesign, useTheme } from '../../theme';

/**
 * Four plain tabs: Clips · Play · Community · Me. Stroke icons, 12px labels, selected = ink +
 * bold, unselected = muted; the bar is the theme background with a hairline top border. On
 * routes listed in VIDEO_BAR_ROUTES (Clips) the bar is a solid dark bar with no border so it
 * sits on the full-bleed video. See docs/DESIGN_SYSTEM.md.
 */
export default function TabsLayout() {
  const t = useTheme();
  const d = useDesign();
  const T = useT();
  const insets = useSafeAreaInsets();
  const partyInvites = usePendingPartyInvites();
  const community = T('tab.community', { community: t.words.community });
  return (
    <View style={{ flex: 1, backgroundColor: t.colors.bg }}>
      {/* Banned players see this above every tab (renders nothing otherwise). It pads the top
          safe area itself; tab screens' SafeAreaViews then only pad what still overlaps. */}
      <BannedBanner safeArea force />
      <BannedBannerHost>
        <Tabs
          // The bar is a normal (non-floating) bar: screens end where it starts, so no screen
          // needs bottom padding for it.
          tabBar={(props) => (
            <BarToneContext.Provider value={barToneFor(props.state.routes[props.state.index]?.name ?? '')}>
              {/* Teens waiting for a parent's OK (renders nothing otherwise). */}
              <ConsentBanner />
              <BottomTabBar {...props} />
            </BarToneContext.Provider>
          )}
          screenOptions={({ route }) => {
            const video = barToneFor(route.name) === 'video';
            const bar = video ? d.tabBarVideo : d.tabBar;
            return {
              headerShown: false,
              tabBarStyle: {
                height: BAR_HEIGHT + insets.bottom,
                paddingBottom: insets.bottom,
                backgroundColor: bar.bg,
                borderTopColor: bar.border,
                borderTopWidth: video ? 0 : StyleSheet.hairlineWidth,
                elevation: 0,
                shadowOpacity: 0,
              },
              tabBarActiveTintColor: bar.active,
              tabBarInactiveTintColor: bar.inactive,
            };
          }}
        >
          {/* Clips feed (opens first) */}
          <Tabs.Screen
            name="index"
            options={{
              title: T('tab.clips'),
              tabBarButtonTestID: tabTestId('index'),
              tabBarButton: (props) => <BarTab {...props} icon="film-outline" label={T('tab.clips')} />,
            }}
          />
          {/* Play hub: Lobby (party) · Duo finder · Compete (scrims, cups, lobbies, teams) */}
          <Tabs.Screen
            name="play"
            options={{
              title: T('tab.play'),
              tabBarButtonTestID: tabTestId('play'),
              tabBarAccessibilityLabel: partyInvites > 0 ? T('tab.playInvitesA11y', { count: partyInvites }) : T('tab.playA11y'),
              tabBarButton: (props) => <PlayTabButton {...props} badge={partyInvites} />,
            }}
          />
          {/* Community: takes (opinions) and questions; the theme can rename it (Scrolls) */}
          <Tabs.Screen
            name="community"
            options={{
              title: community,
              tabBarButtonTestID: tabTestId('community'),
              tabBarButton: (props) => <BarTab {...props} icon="people-outline" label={community} />,
            }}
          />
          <Tabs.Screen
            name="profile"
            options={{
              title: T('tab.me'),
              tabBarButtonTestID: tabTestId('profile'),
              tabBarButton: (props) => <BarTab {...props} icon="person-outline" label={T('tab.me')} />,
            }}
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
