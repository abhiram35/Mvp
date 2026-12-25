import * as Clipboard from 'expo-clipboard';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Share, StyleSheet, View } from 'react-native';
import { Button, Card, EmptyState, Screen, SectionHeader, Text } from '../components/ui';
import { clearSavedCode, createLinkCode, getMyConsent, readSavedCode } from '../features/age/api';
import { formatCountdown, formatLinkCode, isStoredCodeCurrent, secondsLeft, type LinkCode } from '../features/age/logic';
import { isConsentBlocked } from '../lib/ageGate';
import { useT } from '../lib/i18n';
import { getOnline } from '../lib/network';
import { errorMessage } from '../lib/supabase';
import { useAuth, useUserId } from '../providers/AuthProvider';
import { fontSize, spacing, useTheme } from '../theme';

/** Only while this screen is on top and the app is in the foreground (battery). */
const POLL_MS = 15_000;

/** Teen waiting for approval (or with access turned off): shows the code a parent enters. */
export default function ParentApprovalScreen() {
  const t = useTheme();
  const T = useT();
  const userId = useUserId();
  const { age, refreshProfile } = useAuth();
  const blocked = isConsentBlocked(age);
  const [code, setCode] = useState<LinkCode | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [busy, setBusy] = useState<'code' | 'check' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const autoTried = useRef(false);
  const consent = age.consent;

  const newCode = useCallback(async () => {
    setBusy('code');
    setError(null);
    setNote(null);
    try {
      setCode(await createLinkCode(userId));
      setNow(Date.now());
    } catch (e) {
      setError(getOnline() ? errorMessage(e) : T('parent.ask.offline'));
    } finally {
      setBusy(null);
    }
  }, [userId, T]);

  /** Re-reads the consent status; also drops a saved code the server has replaced. */
  const check = useCallback(async () => {
    const saved = await readSavedCode(userId);
    // Show the saved code straight away so it works offline.
    if (saved && secondsLeft(saved.expiresAt) > 0) setCode(saved);
    try {
      const mine = await getMyConsent();
      setError(null);
      if (mine.status.consent !== consent) {
        if (mine.status.consent === 'granted') await clearSavedCode(userId);
        await refreshProfile();
        return false;
      }
      // Read again: "New code" may have saved one while we were asking.
      const latest = await readSavedCode(userId);
      const usable = latest && isStoredCodeCurrent(latest, mine.codeExpiresAt);
      setCode(usable ? latest : null);
      // First visit with no code anywhere: make one without asking. A code made on another phone
      // stays valid until the teen asks for a new one.
      if (!usable && !mine.codeExpiresAt && !autoTried.current) {
        autoTried.current = true;
        await newCode();
      }
      return true;
    } catch (e) {
      setError(getOnline() ? errorMessage(e) : T('parent.ask.offline'));
      return false;
    }
  }, [userId, consent, refreshProfile, newCode, T]);

  useFocusEffect(
    useCallback(() => {
      if (!blocked) return;
      void check();
      const poll = setInterval(() => {
        if (AppState.currentState === 'active') void check();
      }, POLL_MS);
      const sub = AppState.addEventListener('change', (state) => {
        if (state === 'active') void check();
      });
      return () => {
        clearInterval(poll);
        sub.remove();
      };
    }, [blocked, check]),
  );

  const left = secondsLeft(code?.expiresAt, now);
  const live = !!code && left > 0;
  useEffect(() => {
    if (!live) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [live]);

  const leave = () => (router.canGoBack() ? router.back() : router.replace('/'));

  if (!blocked) {
    return (
      <Screen edges={['bottom']}>
        <EmptyState
          icon="checkmark-circle-outline"
          title={T('parent.ask.approved')}
          message={T('parent.ask.approvedBody')}
          action={<Button title={T('parent.ask.approvedCta')} onPress={leave} />}
        />
      </Screen>
    );
  }

  const copy = async () => {
    if (!code) return;
    await Clipboard.setStringAsync(code.code);
    setNote(T('parent.ask.copied'));
  };
  const share = () => {
    if (code) void Share.share({ message: T('parent.ask.shareText', { code: code.code }) }).catch(() => undefined);
  };
  const checkNow = async () => {
    setBusy('check');
    setNote(null);
    if (await check()) setNote(T('parent.ask.stillWaiting'));
    setBusy(null);
  };
  const revoked = consent === 'revoked';

  return (
    <Screen scroll edges={['bottom']}>
      <Text variant="heading" accessibilityRole="header" style={styles.title}>
        {revoked ? T('parent.ask.revokedTitle') : T('parent.ask.title')}
      </Text>
      <Text muted>{revoked ? T('parent.ask.revoked') : T('parent.ask.pending')}</Text>

      <Card roomy style={styles.card}>
        {live ? (
          <>
            <Text variant="kicker">{T('parent.ask.codeLabel')}</Text>
            <Text
              selectable
              adjustsFontSizeToFit
              numberOfLines={1}
              accessibilityLabel={T('parent.ask.codeA11y', { code: code.code.split('').join(' ') })}
              style={[styles.code, { fontFamily: t.fonts.heading }]}
            >
              {formatLinkCode(code.code)}
            </Text>
            <Text variant="label" style={styles.center}>{T('parent.ask.expiresIn', { time: formatCountdown(left) })}</Text>
            <View style={styles.row}>
              <Button title={T('parent.ask.copy')} icon="copy-outline" variant="secondary" onCard onPress={() => void copy()} style={styles.half} />
              <Button title={T('parent.ask.share')} icon="share-outline" onPress={share} style={styles.half} />
            </View>
            <Button title={T('parent.ask.newCode')} variant="ghost" onPress={() => void newCode()} loading={busy === 'code'} />
          </>
        ) : (
          <>
            {code ? <Text style={[styles.center, { marginBottom: spacing.md }]}>{T('parent.ask.expired')}</Text> : null}
            <Button title={code ? T('parent.ask.newCode') : T('parent.ask.getCode')} onPress={() => void newCode()} loading={busy === 'code'} />
          </>
        )}
      </Card>

      {error ? <Text style={[styles.center, { color: t.colors.danger }]} accessibilityLiveRegion="polite">{error}</Text> : null}
      {note ? <Text variant="label" style={styles.center} accessibilityLiveRegion="polite">{note}</Text> : null}

      <SectionHeader title={T('parent.ask.stepsTitle')} />
      {[T('parent.ask.step1'), T('parent.ask.step2'), T('parent.ask.step3')].map((step, i) => (
        <Text key={i} style={styles.step}>{`${i + 1}. ${step}`}</Text>
      ))}

      <Button title={T('parent.ask.check')} variant="secondary" icon="refresh" onPress={() => void checkNow()} loading={busy === 'check'} style={{ marginTop: spacing.lg }} />
      <Button title={T('parent.ask.browse')} variant="ghost" onPress={leave} style={{ marginTop: spacing.sm }} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  title: { marginTop: spacing.lg, marginBottom: spacing.sm },
  card: { marginTop: spacing.xl, marginBottom: spacing.md, gap: spacing.sm },
  code: { fontSize: fontSize.moment, lineHeight: Math.round(fontSize.moment * 1.3), textAlign: 'center', letterSpacing: 2 },
  center: { textAlign: 'center' },
  row: { flexDirection: 'row', gap: spacing.md },
  half: { flex: 1 },
  step: { marginBottom: spacing.sm },
});
