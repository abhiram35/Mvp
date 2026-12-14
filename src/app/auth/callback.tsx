import { router } from 'expo-router';
import * as Linking from 'expo-linking';
import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { Button, EmptyState, LoadingState, Screen } from '../../components/ui';
import { completeOAuthRedirect } from '../../features/auth/oauth';
import { useAuth } from '../../providers/AuthProvider';
import { spacing } from '../../theme';

/**
 * Landing route of the OAuth redirect (vinq://auth/callback?code=…) for when the app is opened by
 * the deep link instead of the in-app browser session handing the URL back. It validates the URL,
 * trades the code for a session and leaves; the root layout guard then shows onboarding or the app.
 */
export default function AuthCallbackScreen() {
  const { session } = useAuth();
  const url = Linking.useLinkingURL();
  const [error, setError] = useState<string | null>(null);
  const started = useRef(false);

  useEffect(() => {
    if (!url || started.current) return;
    started.current = true;
    completeOAuthRedirect(url).then(
      () => router.replace('/'),
      (e: unknown) => setError(e instanceof Error ? e.message : 'Sign-in failed. Please try again.'),
    );
  }, [url]);

  // Already signed in (the other path finished first): nothing left to do here.
  useEffect(() => {
    if (session) router.replace('/');
  }, [session]);

  if (error) {
    return (
      <Screen>
        <EmptyState
          icon="alert-circle-outline"
          title="Couldn't sign you in"
          message={error}
          action={
            <View style={{ marginTop: spacing.md }}>
              <Button title="Back to sign in" onPress={() => router.replace('/sign-in')} />
            </View>
          }
        />
      </Screen>
    );
  }
  return (
    <Screen>
      <LoadingState />
    </Screen>
  );
}
