import { useState } from 'react';
import type { StyleProp, ViewStyle } from 'react-native';
import { Button } from '../../components/ui';
import { Alert } from '../../lib/dialog';
import { errorMessage } from '../../lib/supabase';
import { setFollowing } from './api';
import { followButtonLabel, toggledFollow, type FollowSummary } from './logic';

/**
 * Follow · Follow back · Following. Optimistic; rolls back and explains on failure.
 * Renders nothing when following isn't possible (blocked, a teen who isn't your friend).
 */
export function FollowButton({
  profileId,
  summary,
  onChange,
  style,
  size = 'md',
}: {
  profileId: string;
  summary: FollowSummary;
  onChange: (next: FollowSummary) => void;
  style?: StyleProp<ViewStyle>;
  size?: 'sm' | 'md';
}) {
  const [busy, setBusy] = useState(false);
  if (!summary.i_follow && !summary.can_follow) return null;

  const toggle = async () => {
    if (busy) return;
    const before = summary;
    onChange(toggledFollow(before));
    setBusy(true);
    try {
      const next = await setFollowing(profileId, !before.i_follow);
      if (next) onChange(next);
    } catch (e) {
      onChange(before);
      Alert.alert(before.i_follow ? "Couldn't unfollow" : "Couldn't follow", errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Button
      title={followButtonLabel(summary)}
      icon={summary.i_follow ? 'checkmark' : 'add'}
      variant={summary.i_follow ? 'secondary' : 'primary'}
      onPress={() => void toggle()}
      style={style}
      size={size}
      accessibilityLabel={summary.i_follow ? 'Following. Tap to unfollow' : followButtonLabel(summary)}
    />
  );
}
