import { router } from 'expo-router';
import { Tabs, BottomTabBar } from 'expo-router/js-tabs';
import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BAR_HEIGHT, BarTab, BarToneContext, barToneFor, PlayTabButton } from '../../features/lobby/PlayTabButton';
import { tabTestId } from '../../features/lobby/playRoutes';
import { usePendingPartyInvites } from '../../features/lobby/usePlayBadge';
import { BannedBanner, BannedBannerHost } from '../../features/moderation/BannedBanner';
import { UpdateBanner } from '../../features/updates/UpdateBanner';
import { shouldShowWelcome } from '../../features/onboarding/welcome';
import { useAuth } from '../../providers/AuthProvider';
import { useT } from '../../lib/i18n';
import { shortGameName } from '../../features/space/logic';
import { useSpace } from '../../features/space/SpaceProvider';
import { TabBarFx } from '../../components/fx';
import { Alert } from '../../lib/dialog';
import { takeReplaced, useDesign, useTheme } from '../../theme';

/**
 * Four plain tabs: Community (home) · Clips · Play · Me. Stroke icons, 12px labels, selected = ink +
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
  const { session, profile } = useAuth();
  const uid = session?.user.id ?? null;
  const createdAt = profile?.created_at ?? null;

  // New players see the welcome screen once, the first time they reach the app.
  useEffect(() => {
    if (!uid || !createdAt) return;
    let live = true;
    void shouldShowWelcome(uid, createdAt).then((show) => {
      if (live && show) router.push('/welcome');
    });
    return () => {
      live = false;
    };
  }, [uid, createdAt]);

  // A redesign replaced the theme they had picked: say so once, with the way back.
  useEffect(() => {
    if (!takeReplaced()) return;
    Alert.alert('Vinq has a new look', 'This one is Arena. Strike and Sakura are new too, and your old theme is still there: Settings → Theme.', [
      { text: 'See themes', onPress: () => router.push('/settings/theme') },
      { text: 'Keep Arena', style: 'cancel' },
    ]);
  }, []);

  const community = T('tab.community', { community: t.words.community });
  // Game Spaces: the home tab is your space, named after its game ("VALORANT", "CS2").
  const space = useSpace();
  const homeLabel = space.game ? shortGameName(space.game).slice(0, 10) : community;
  return (
    <View style={{ flex: 1, backgroundColor: t.colors.bg }}>
      {/* Banned players see this above every tab (renders nothing otherwise). It pads the top
          safe area itself; tab screens' SafeAreaViews then only pad what still overlaps. */}
      <BannedBanner safeArea force />
      {/* GitHub test builds only: "Update ready" with a one-tap download + install. */}
      <UpdateBanner />
      <BannedBannerHost>
        <Tabs
          // The bar is a normal (non-floating) bar: screens end where it starts, so no screen
          // needs bottom padding for it.
          tabBar={(props) => (
            <BarToneContext.Provider value={barToneFor(props.state.routes[props.state.index]?.name ?? '')}>
              <View>
                <BottomTabBar {...props} />
                {/* The theme's light along the bar's top edge (not over full-screen video). */}
                {barToneFor(props.state.routes[props.state.index]?.name ?? '') === 'default' ? <TabBarFx /> : null}
              </View>
            </BarToneContext.Provider>
          )}
          screenOptions={({ route }) => {
            const video = barToneFor(route.name) === 'video';
            const bar = video ? d.tabBarVideo : d.tabBar;
            return {
              headerShown: false,
              // Tabs you're not looking at stay mounted but stop re-rendering (react-native-screens
              // freeze), so live updates on one tab don't make the visible one stutter.
              freezeOnBlur: true,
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
          {/* Community (home, opens first): takes, questions and events; the theme can rename it (Scrolls) */}
          <Tabs.Screen
            name="index"
            options={{
              title: homeLabel,
              tabBarButtonTestID: tabTestId('index'),
              tabBarButton: (props) => <BarTab {...props} icon={space.game ? 'planet-outline' : 'people-outline'} label={homeLabel} />,
            }}
          />
          {/* Clips feed */}
          <Tabs.Screen
            name="clips"
            options={{
              title: T('tab.clips'),
              tabBarButtonTestID: tabTestId('clips'),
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
          <Tabs.Screen
            name="profile"
            options={{
              title: T('tab.me'),
              tabBarButtonTestID: tabTestId('profile'),
              tabBarButton: (props) => <BarTab {...props} icon="person-outline" label={T('tab.me')} />,
            }}
          />
          {/* Old tab routes, kept as hidden redirects into the Play hub (deep links, notifications, e2e). */}
          <Tabs.Screen name="community" options={{ href: null }} />
          <Tabs.Screen name="lobby" options={{ href: null }} />
          <Tabs.Screen name="squad" options={{ href: null }} />
          <Tabs.Screen name="duo" options={{ href: null }} />
        </Tabs>
      </BannedBannerHost>
    </View>
  );
}
