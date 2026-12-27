import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Button, EmptyState, ErrorState, IconButton, ListRow, LoadingState, Screen, ScreenHeader } from '../../components/ui';
import { useCreatorStats, useFollowSummary } from '../../features/creator/api';
import { creatorTeaser } from '../../features/creator/logic';
import { unregisterPush } from '../../features/notifications/push';
import { BannedBanner } from '../../features/moderation/BannedBanner';
import { useGames } from '../../features/games/useGames';
import { ProfileGamesList } from '../../features/profile/ProfileGamesList';
import { SteamCard } from '../../features/steam/SteamCard';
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
    }, [reload, reloadFollow, refreshCreator]),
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
    <Screen scroll>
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
        onFollowersPress={() => router.push('/creator/followers')}
      >
        <View style={styles.actions}>
          <Button title="Edit profile" icon="create-outline" variant="secondary" style={{ flex: 1 }} onPress={() => router.push('/settings/edit-profile')} />
          <Button
            title={friendRequests > 0 ? `Friends · ${friendRequests} new` : 'Friends'}
            icon="people-outline"
            variant="secondary"
            style={{ flex: 1 }}
            onPress={() => router.push(friendRequests > 0 ? '/friends?tab=requests' : '/friends')}
          />
        </View>
      </ProfileHeader>

      {/* Creator stats: hidden only when the server doesn't have them yet. */}
      {creator || !creatorError ? (
        <ListRow
          icon="stats-chart-outline"
          title="Creator stats"
          subtitle={creatorTeaser(creator)}
          onPress={() => router.push('/creator')}
          divider="none"
          flush
        />
      ) : null}

      <View style={styles.section}>
        <ProfileGamesList games={games} gameIds={gameIds} own profileId={userId ?? undefined} onChanged={() => void reload()} />
        {userId ? (
          <SteamCard
            account={steam}
            own
            profileId={userId}
            myGameIds={games.map((g) => g.game_id)}
            onChanged={() => void reload()}
            loadError={steamError}
            onRetry={() => void reload()}
          />
        ) : null}
      </View>
    </Screen>
  );
}

const useStyles = makeStyles(() =>
  StyleSheet.create({
    section: { marginTop: spacing.xl },
    headerActions: { flexDirection: 'row', alignItems: 'center' },
    actions: { flexDirection: 'row', gap: spacing.sm },
  }),
);
