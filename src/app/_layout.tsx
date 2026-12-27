import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useSyncExternalStore } from 'react';
import { View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { OfflineBanner } from '../components/OfflineBanner';
import { DialogHost } from '../lib/dialog';
import { EmptyState, HeaderStage, LoadingState, Screen } from '../components/ui';
import type { Gate } from '../features/age/logic';
import { UnderAgeScreen } from '../features/age/UnderAgeScreen';
import { underAge } from '../lib/ageGate';
import { initI18n, useI18nReady, useT } from '../lib/i18n';
import { initSentry, wrapRoot } from '../lib/sentry';
import { isSupabaseConfigured } from '../lib/supabase';
import { NotificationsBridge } from '../features/notifications/NotificationsBridge';
import { SafetySync } from '../features/safety/prefs';
import { E2EEKeeper } from '../features/chat/e2ee/E2EEKeeper';
import { SpaceProvider } from '../features/space/SpaceProvider';
import { GGErrorBoundary, installGlobalErrorHandlers, useAppOpenTracking } from '../features/telemetry';
import { AuthProvider, useAuth } from '../providers/AuthProvider';
import { ThemeProvider, useTheme, useThemeSwitcher } from '../theme';

// Deep links that cold-start the app on a stack screen (/clips/[id], /chats, /lfg, …) get the
// tabs underneath, so Back has somewhere to go (Expo Router reads `unstable_settings.anchor`).
export const unstable_settings = { anchor: '(tabs)' };

// Crash reporting (Sentry) starts first and is a no-op without EXPO_PUBLIC_SENTRY_DSN.
initSentry();
// Capture crashes and unhandled errors into Supabase (app_errors) from the very start.
installGlobalErrorHandlers();
// Read the saved app language (docs/I18N.md); RootNavigator waits for it so there is no English flash.
void initI18n();

/** Logs app_open for beta metrics (at most every 30 minutes, only when signed in). */
function AppOpenTracker() {
  useAppOpenTracking();
  return null;
}

function RootNavigator() {
  const { initializing, gate } = useAuth();
  const T = useT();
  const tooYoung = useSyncExternalStore(underAge.subscribe, underAge.get, underAge.get);
  const t = useTheme();
  const { ready: themeReady } = useThemeSwitcher();
  const i18nReady = useI18nReady();

  if (!isSupabaseConfigured) {
    return (
      <Screen>
        <EmptyState
          icon="construct-outline"
          title="Connect Supabase"
          message="Copy .env.example to .env, add your Supabase URL and anon key, then restart the app."
        />
      </Screen>
    );
  }

  if (initializing || !themeReady || !i18nReady) {
    return (
      <Screen>
        <LoadingState />
      </Screen>
    );
  }

  if (tooYoung) return <UnderAgeScreen />;

  // Explicit redirect targets for guarded routes. Without these, Expo Router falls back
  // to the first unguarded route group (e.g. "/(auth)"), which has no index screen.
  const home = HOME[gate];
  const onboarded = gate === 'app';

  return (
    <Stack
      screenOptions={{
        // The stage lights run on behind the header (its own colour must stay unset for that).
        headerBackground: () => <HeaderStage />,
        headerTintColor: t.colors.text,
        headerTitleStyle: { fontFamily: t.fonts.heading, fontSize: 20 },
        headerShadowVisible: false,
        contentStyle: { backgroundColor: t.colors.bg },
        // Screens underneath the one you're on stop re-rendering until you go back to them.
        freezeOnBlur: true,
      }}
    >
      {/* Auth callback (email confirmation / OAuth return): deliberately OUTSIDE every Stack.Protected
          guard, so it opens while signed out (or mid sign-in) without being redirected away. */}
      <Stack.Screen name="auth/callback" options={{ headerShown: false }} />

      {/* Signed out: sign in / sign up (owned by the Auth & Profile agent) */}
      <Stack.Protected guard={gate === 'signedOut'} redirectTo={home}>
        <Stack.Screen name="(auth)" options={{ headerShown: false }} />
      </Stack.Protected>

      {/* Every account without an age band: birth month/year + terms, before anything else */}
      <Stack.Protected guard={gate === 'age'} redirectTo={home}>
        <Stack.Screen name="age" options={{ headerShown: false }} />
      </Stack.Protected>

      {/* Signed in but no profile yet: onboarding (owned by the Auth & Profile agent) */}
      <Stack.Protected guard={gate === 'onboarding'} redirectTo={home}>
        <Stack.Screen name="onboarding" options={{ headerShown: false }} />
      </Stack.Protected>

      {/* Fully set up: the main app */}
      <Stack.Protected guard={onboarded} redirectTo={home}>
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        {/* One-time welcome for new players (features/onboarding/welcome), opened from the tabs. */}
        <Stack.Screen name="welcome" options={{ headerShown: false, gestureEnabled: false }} />
        {/* LFG board ("Lobbies"), moved out of the tab bar, opened from the Play hub (Compete) */}
        {/* The board has its own editorial header (with a back link), so no stack header: avoids a doubled title. */}
        <Stack.Screen name="lfg/index" options={{ title: t.words.lobbies, headerShown: false }} />
        {/* Messages (Instagram-style inbox): opened from the paper-plane button on Clips and Me → Messages. */}
        {/* Own top bar (back, title, new message), so no stack header. */}
        <Stack.Screen name="chats" options={{ title: 'Messages', headerShown: false }} />
        <Stack.Screen name="messages/new" options={{ title: 'New message' }} />
        {/* Clips (owned by the Clips engineer; screens may override these options) */}
        <Stack.Screen name="clips/[id]" options={{ title: 'Clip' }} />
        {/* LFG agent */}
        <Stack.Screen name="lfg/[id]" options={{ title: 'Lobby' }} />
        {/* Auth & Profile agent */}
        <Stack.Screen name="user/[id]" options={{ title: 'Player' }} />
        <Stack.Screen name="settings/index" options={{ title: 'Settings' }} />
        <Stack.Screen name="settings/edit-profile" options={{ title: 'Edit profile' }} />
        <Stack.Screen name="settings/blocked" options={{ title: 'Blocked players' }} />
        <Stack.Screen name="settings/safety" options={{ title: T('safety.title') }} />
        <Stack.Screen name="report" options={{ title: 'Report', presentation: 'modal' }} />
        {/* Theme picker */}
        <Stack.Screen name="settings/theme" options={{ title: 'Theme' }} />
        {/* Chat & Friends agent */}
        <Stack.Screen name="chat/[id]" options={{ title: 'Chat' }} />
        <Stack.Screen name="friends" options={{ title: 'Friends' }} />
        <Stack.Screen name="feedback" options={{ title: 'Send feedback', presentation: 'modal' }} />
        {/* Engagement agent */}
        <Stack.Screen name="notifications" options={{ title: 'Activity' }} />
        {/* Creator v1 (0040) */}
        <Stack.Screen name="creator/index" options={{ title: 'Creator stats' }} />
        <Stack.Screen name="creator/followers" options={{ title: 'Followers' }} />
        {/* Safety agent: moderators only (screen checks get_my_status) */}
        <Stack.Screen name="moderation" options={{ title: 'Moderation' }} />
        {/* Community agent */}
        <Stack.Screen name="community/[id]" options={{ title: 'Post' }} />
        {/* Scrims (Phase 1) */}
        <Stack.Screen name="scrims/index" options={{ title: 'Scrims' }} />
        <Stack.Screen name="scrims/[id]" options={{ title: 'Scrim' }} />
        <Stack.Screen name="teams/index" options={{ title: 'My teams' }} />
        <Stack.Screen name="teams/[id]" options={{ title: 'Team' }} />
        <Stack.Screen name="teams/edit" options={{ title: 'Edit team' }} />
        {/* Tournaments (Phase 2) */}
        <Stack.Screen name="tournaments/[id]" options={{ title: 'Tournament' }} />
        <Stack.Screen name="tournaments/match/[id]" options={{ title: 'Match' }} />
        <Stack.Screen name="clips/new" options={{ title: 'Share a clip', presentation: 'modal' }} />
        <Stack.Screen name="lfg/new" options={{ title: 'Host lobby', presentation: 'modal' }} />
        <Stack.Screen name="community/new" options={{ title: 'New post', presentation: 'modal' }} />
        <Stack.Screen name="scrims/new" options={{ title: 'Post a scrim', presentation: 'modal' }} />
        <Stack.Screen name="teams/new" options={{ title: 'Create a team', presentation: 'modal' }} />
        <Stack.Screen name="teams/recruit" options={{ title: 'Post an opening', presentation: 'modal' }} />
        <Stack.Screen name="teams/apply" options={{ title: 'Apply' }} />
        <Stack.Screen name="scrims/lft" options={{ title: 'Looking for a team', presentation: 'modal' }} />
        <Stack.Screen name="tournaments/new" options={{ title: 'Host a tournament', presentation: 'modal' }} />
        <Stack.Screen name="organisers/apply" options={{ title: 'Apply to host', presentation: 'modal' }} />
        {/* Completing a Steam link */}
        <Stack.Screen name="steam-linked" options={{ headerShown: false, animation: 'none' }} />
      </Stack.Protected>
    </Stack>
  );
}

const HOME = { signedOut: '/sign-in', age: '/age', onboarding: '/onboarding', app: '/' } as const satisfies Record<Gate, string>;

function ThemedStatusBar() {
  const t = useTheme();
  return <StatusBar style={t.dark ? 'light' : 'dark'} />;
}

function RootLayout() {
  return (
    <SafeAreaProvider>
      <AppOpenTracker />
      <ThemeProvider>
        <GGErrorBoundary name="root">
          <AuthProvider>
            {/* Game Spaces: remembers your game and gives the app its colour (TintProvider). */}
            <SpaceProvider>
              <ThemedStatusBar />
              <NotificationsBridge />
              <SafetySync />
              <E2EEKeeper />
              <View style={{ flex: 1 }}>
                <OfflineBanner />
                <RootNavigator />
              </View>
              {/* Themed Alert.alert dialogs (src/lib/dialog.tsx). */}
              <DialogHost />
            </SpaceProvider>
          </AuthProvider>
        </GGErrorBoundary>
      </ThemeProvider>
    </SafeAreaProvider>
  );
}

// Sentry's wrapper adds touch/navigation breadcrumbs; it returns the component untouched when disabled.
export default wrapRoot(RootLayout);
