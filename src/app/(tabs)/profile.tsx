import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button, EmptyState, ErrorState, IconButton, LoadingState, Screen, ScreenHeader } from '../../components/ui';
import { useProfileClips } from '../../features/clips/ProfileClips';
import { useCreatorStats, useFollowSummary } from '../../features/creator/api';
import { CreatorStatsCard } from '../../features/creator/CreatorStatsCard';
import { coverGameId } from '../../features/profile/cover';
import { ProfileCover } from '../../features/profile/ProfileCover';
import { ProfileSections } from '../../features/profile/ProfileSections';
import { unregisterPush } from '../../features/notifications/push';
import { BannedBanner } from '../../features/moderation/BannedBanner';
import { useGames } from '../../features/games/useGames';
import { ProfileHeader } from '../../features/profile/ProfileHeader';
import { mainRankLabel } from '../../features/reputation/trust';
import { useProfile } from '../../features/profile/useProfile';
import { useIncomingRequestCount } from '../../features/friends/hooks';
import { useAuth, useUserId } from '../../providers/AuthProvider';
import { makeStyles, spacing } from '../../theme';

export default function MyProfileScreen() {
  const styles = useStyles();
  const userId = useUserId();
  const { signOut } = useAuth();
  const { profile, games, gameIds, steam, steamError, loading, error, reload } = useProfile(userId);
  const { byId } = useGames();
  const { count: friendRequests } = useIncomingRequestCount();
  const nowPlaying = byId(games.find((g) => g.play_status === 'playing')?.game_id) ?? null;
  const [signingOut, setSigningOut] = useState(false);
  const { summary: follow, reload: reloadFollow } = useFollowSummary(userId ?? undefined);
  const { stats: creator, error: creatorError, refresh: refreshCreator } = useCreatorStats(7);
  const clips = useProfileClips(userId ?? undefined, true);
  const reloadClips = clips.reload;
  const coverGame = byId(coverGameId(games));
  const insets = useSafeAreaInsets();

  // Only for the "profile not found" state; Settings has the normal Sign out.
  const doSignOut = async () => {
    setSigningOut(true);
    try {
      await Promise.race([unregisterPush(), new Promise((resolve) => setTimeout(resolve, 4000))]);
    } catch {
      // ignore
    } finally {
      await signOut();
    }
  };

  // Pick up edits made on the edit-profile screen.
  useFocusEffect(
    useCallback(() => {
      void reload();
      reloadFollow();
      refreshCreator();
      reloadClips();
    }, [reload, reloadFollow, refreshCreator, reloadClips]),
  );

  if (loading && !profile) {
    return (
      <Screen>
        <LoadingState />
      </Screen>
    );
  }
  if (error && !profile) {
    return (
      <Screen>
        <ErrorState message={error} onRetry={reload} />
      </Screen>
    );
  }
  if (!profile) {
    return (
      <Screen>
        <EmptyState
          icon="person-outline"
          title="Profile not found"
          action={<Button title="Sign out" variant="secondary" loading={signingOut} onPress={() => void doSignOut()} />}
        />
      </Screen>
    );
  }

  return (
    <Screen scroll fx backdrop={<ProfileCover game={coverGame} inset={insets.top} />}>
      <ScreenHeader
        title={profile.username ? `@${profile.username}` : 'Me'}
        right={
          <View style={styles.headerActions}>
            <IconButton icon="settings-outline" accessibilityLabel="Settings" onPress={() => router.push('/settings')} />
          </View>
        }
      />
      {/* Hidden when the tabs layout already shows it above every tab. */}
      <BannedBanner />
      <ProfileHeader
        profile={profile}
        gamesCount={games.length}
        own
        nowPlaying={nowPlaying}
        rank={mainRankLabel(games, (gid) => byId(gid)?.name)}
        followers={follow?.followers}
        clips={clips.loaded ? clips.clips.length : null}
        onFollowersPress={() => router.push('/creator/followers')}
      >
        <View style={styles.actions}>
          <Button title="Edit profile" icon="create-outline" variant="secondary" style={{ flex: 1 }} onPress={() => router.push('/settings/edit-profile')} />
          <Button
            title={friendRequests > 0 ? `Friends +${friendRequests}` : 'Friends'}
            accessibilityLabel={friendRequests > 0 ? `Friends. ${friendRequests} new ${friendRequests === 1 ? 'request' : 'requests'}` : 'Friends'}
            icon="people-outline"
            variant="secondary"
            style={{ flex: 1 }}
            onPress={() => router.push(friendRequests > 0 ? '/friends?tab=requests' : '/friends')}
          />
        </View>
      </ProfileHeader>

      {/* Only on your own profile, and hidden only when the server doesn't have stats yet. */}
      {creator || !creatorError ? <CreatorStatsCard stats={creator} /> : null}

      {userId ? (
        <ProfileSections
          own
          profileId={userId}
          clips={clips}
          games={games}
          gameIds={gameIds}
          steam={steam}
          steamError={steamError}
          onChanged={() => void reload()}
        />
      ) : null}
    </Screen>
  );
}

const useStyles = makeStyles(() =>
  StyleSheet.create({
    headerActions: { flexDirection: 'row', alignItems: 'center' },
    actions: { flexDirection: 'row', gap: spacing.sm },
  }),
);
