import * as AppleAuthentication from 'expo-apple-authentication';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Button, Text } from '../../components/ui';
import type { SocialProvider } from '../../lib/authLinks';
import { openPrivacyPolicy, openTerms } from '../../lib/legalLinks';
import { designTokens, spacing, useTheme } from '../../theme';
import { enabledSocialProviders, isAppleSignInAvailable, signInWithApple, signInWithOAuthProvider } from './oauth';

const LABELS: Record<Exclude<SocialProvider, 'apple'>, { title: string; icon: 'logo-discord' | 'logo-google' }> = {
  discord: { title: 'Continue with Discord', icon: 'logo-discord' },
  google: { title: 'Continue with Google', icon: 'logo-google' },
};

/**
 * "Continue with Discord / Google" and (iOS) the native "Sign in with Apple" button, for the
 * providers listed in EXPO_PUBLIC_AUTH_PROVIDERS. Renders nothing when none is enabled, so the
 * sign-in screen is unchanged until the providers are configured in the Supabase dashboard.
 * On success the session changes and the root layout guard moves on (onboarding or the app).
 */
export function SocialButtons({ onError, disabled }: { onError: (message: string | null) => void; disabled?: boolean }) {
  const t = useTheme();
  const [providers] = useState(enabledSocialProviders);
  const [busy, setBusy] = useState<SocialProvider | null>(null);
  const [appleOk, setAppleOk] = useState(false);

  useEffect(() => {
    if (!providers.includes('apple')) return;
    let live = true;
    void isAppleSignInAvailable().then((ok) => {
      if (live) setAppleOk(ok);
    });
    return () => {
      live = false;
    };
  }, [providers]);

  const run = async (provider: SocialProvider, fn: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(provider);
    onError(null);
    try {
      await fn();
    } catch (e) {
      onError(e instanceof Error ? e.message : 'Something went wrong. Please try again.');
    } finally {
      setBusy(null);
    }
  };

  const shown = providers.filter((p) => p !== 'apple' || appleOk);
  if (shown.length === 0) return null;
  const locked = disabled || busy !== null;

  return (
    <View style={styles.wrap}>
      <View style={styles.or} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <View style={[styles.line, { backgroundColor: t.colors.border }]} />
        <Text variant="caption" style={{ marginHorizontal: spacing.md }}>or</Text>
        <View style={[styles.line, { backgroundColor: t.colors.border }]} />
      </View>
      {shown.map((p) =>
        p === 'apple' ? (
          // Apple's own button: required look for Sign in with Apple (App Store review).
          <View key={p} style={[styles.apple, locked && { opacity: 0.5 }]} pointerEvents={locked ? 'none' : 'auto'}>
            <AppleAuthentication.AppleAuthenticationButton
              buttonType={AppleAuthentication.AppleAuthenticationButtonType.CONTINUE}
              buttonStyle={t.dark ? AppleAuthentication.AppleAuthenticationButtonStyle.WHITE : AppleAuthentication.AppleAuthenticationButtonStyle.BLACK}
              cornerRadius={t.radius.md}
              style={styles.appleInner}
              onPress={() => void run('apple', signInWithApple)}
            />
          </View>
        ) : (
          <Button
            key={p}
            title={LABELS[p].title}
            icon={LABELS[p].icon}
            variant="secondary"
            loading={busy === p}
            disabled={locked}
            onPress={() => void run(p, () => signInWithOAuthProvider(p))}
            style={styles.btn}
          />
        ),
      )}
      {/* Social sign-up skips the sign-up form's checkboxes, so state the terms here (Play UGC policy). */}
      <Text variant="caption" style={styles.legal}>
        By continuing you agree to the{' '}
        <Text variant="caption" style={{ color: designTokens(t).primaryText }} onPress={() => void openTerms()} accessibilityRole="link">Terms</Text>
        {' '}and confirm you have read the{' '}
        <Text variant="caption" style={{ color: designTokens(t).primaryText }} onPress={() => void openPrivacyPolicy()} accessibilityRole="link">Privacy Policy</Text>.
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { marginTop: spacing.xl },
  or: { flexDirection: 'row', alignItems: 'center', marginBottom: spacing.md },
  line: { flex: 1, height: StyleSheet.hairlineWidth },
  btn: { marginBottom: spacing.sm },
  apple: { marginBottom: spacing.sm },
  appleInner: { width: '100%', height: 48 },
  legal: { textAlign: 'center', marginTop: spacing.sm },
});
