import { router, useFocusEffect } from 'expo-router';
import { useCallback } from 'react';
import { IconButton } from '../../components/ui';
import { useActivityBadge } from './api';

/** Header heart → Activity (notifications + GGs), with an unread badge. */
export function ActivityButton() {
  const { count, refresh } = useActivityBadge();
  useFocusEffect(
    useCallback(() => {
      void refresh();
    }, [refresh]),
  );
  return (
    <IconButton
      icon={count > 0 ? 'heart' : 'heart-outline'}
      badge={count}
      onPress={() => router.push('/notifications')}
      accessibilityLabel={count > 0 ? `Activity, ${count} new` : 'Activity'}
    />
  );
}
