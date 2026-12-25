import { useCallback, useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { Button, EmptyState, Screen, Text } from '../../components/ui';
import { underAge } from '../../lib/ageGate';
import { useT } from '../../lib/i18n';
import { useAuth } from '../../providers/AuthProvider';
import { spacing } from '../../theme';
import { deleteUnderAgeAccount, rememberRefusal } from './api';

/**
 * Shown instead of the whole app after an under-13 answer. Deletes the account, then signs out.
 * Rendered by the root layout from an in-memory flag (not a route), so no link can open it.
 */
export function UnderAgeScreen() {
  const T = useT();
  const { session, signOut } = useAuth();
  // Captured once: signing out clears the session while this screen stays up.
  const userId = useRef(session?.user.id ?? null);
  const started = useRef(false);
  const [state, setState] = useState<'deleting' | 'done' | 'failed'>('deleting');

  const remove = useCallback(async () => {
    setState('deleting');
    try {
      if (userId.current) await deleteUnderAgeAccount(userId.current);
      await signOut();
      setState('done');
    } catch {
      setState('failed');
    }
  }, [signOut]);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    // Remembered first, so it holds even if the deletion below fails or the app is closed.
    void rememberRefusal(userId.current).then(remove);
  }, [remove]);

  const status = state === 'deleting' ? T('age.under.deleting') : state === 'done' ? T('age.under.deleted') : T('age.under.failed');
  return (
    <Screen edges={['top', 'bottom']}>
      <EmptyState
        icon="heart-outline"
        title={T('age.under.title')}
        message={T('age.under.body')}
        action={
          <View style={{ alignItems: 'center', gap: spacing.md }}>
            <Text muted accessibilityLiveRegion="polite" style={{ textAlign: 'center' }}>{status}</Text>
            {state === 'failed' ? <Button title={T('age.under.retry')} onPress={() => void remove()} /> : null}
            {state === 'done' ? <Button title={T('age.under.done')} onPress={() => underAge.set(false)} /> : null}
          </View>
        }
      />
    </Screen>
  );
}
