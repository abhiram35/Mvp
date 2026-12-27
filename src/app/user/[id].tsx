import { Ionicons } from '@expo/vector-icons';
import { Redirect, Stack, router, useLocalSearchParams } from 'expo-router';
import { useHeaderHeight } from 'expo-router/react-navigation';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Alert } from '../../lib/dialog';
import { Button, EmptyState, ErrorState, LoadingState, Screen, SectionHeader } from '../../components/ui';
import { useProfileClips } from '../../features/clips/ProfileClips';
import { coverGameId } from '../../features/profile/cover';
import { ProfileCover } from '../../features/profile/ProfileCover';
import { ProfileSections } from '../../features/profile/ProfileSections';
import { ActionRow } from '../../features/profile/ActionRow';
import { FollowButton } from '../../features/creator/FollowButton';
import { useFollowSummary } from '../../features/creator/api';
import { FriendButton } from '../../features/friends/FriendButton';
import { useGames } from '../../features/games/useGames';
import { ProfileHeader } from '../../features/profile/ProfileHeader';
import { mainRankLabel } from '../../features/reputation/trust';
import { useProfile } from '../../features/profile/useProfile';
import { blockUser, unblockUser, useBlockedIds } from '../../features/safety/blocks';
import { openDm, openReport } from '../../lib/actions';
import { errorMessage } from '../../lib/supabase';
import { useUserId } from '../../providers/AuthProvider';
import { useT } from '../../lib/i18n';
import { makeStyles, spacing, useTheme } from '../../theme';

export default function UserProfileScreen() {
  const params = useLocalSearchParams<{ id: string }>();
  const id = Array.isArray(params.id) ? params.id[0] : params.id;
  const me = useUserId();
  const t = useTheme();
  const headerHeight = useHeaderHeight();
  const T = useT();
  const styles = useStyles();
  const { profile, games, gameIds, steam, loading, error, reload } = useProfile(id);
  const { byId } = useGames();
  const nowPlaying = byId(games.find((g) => g.play_status === 'playing')?.game_id) ?? null;
  const { blockedIds } = useBlockedIds();
  const [busy, setBusy] = useState(false);
  const [messaging, setMessaging] = useState(false);
  const { summary: follow, set: setFollow } = useFollowSummary(id && id !== me ? id : undefined);
  const clips = useProfileClips(id && id !== me ? id : undefined, false);

  if (id && id === me) return <Redirect href="/profile" />;

  const name = profile?.display_name ?? 'this player';
  const isBlocked = !!id && blockedIds.has(id);

  const doBlock = async () => {
    if (!id) return;
    setBusy(true);
    try {
      await blockUser(id);
      router.back();
    } catch (e) {
      Alert.alert("Couldn't block", errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const doUnblock = async () => {
    if (!id) return;
    setBusy(true);
    try {
      await unblockUser(id);
    } catch (e) {
      Alert.alert("Couldn't unblock", errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const confirmBlock = () =>
    Alert.alert(`Block ${name}?`, "They won't be able to message you or join your ${t.words.squad}s, and you won't see their posts. Any friendship is removed.", [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Block', style: 'destructive', onPress: () => void doBlock() },
    ]);

  const openMenu = () => {
    if (!id) return;
    Alert.alert(name, undefined, [
      { text: 'Report player', onPress: () => openReport('profile', id) },
      isBlocked
        ? { text: 'Unblock', onPress: () => void doUnblock() }
        : { text: 'Block player', style: 'destructive', onPress: confirmBlock },
      { text: 'Cancel', style: 'cancel' },
    ]);
  };

  const message = async () => {
    if (!id) return;
    setMessaging(true);
    await openDm(id);
    setMessaging(false);
  };

  const header = (
    <Stack.Screen
      options={{
        title: profile ? `@${profile.username}` : 'Player',
        // The cover starts behind the header.
        headerTransparent: true,
        headerBackground: undefined,
        headerRight: () =>
          id ? (
            <Pressable onPress={openMenu} accessibilityRole="button" accessibilityLabel="More options" hitSlop={8} style={styles.menuBtn}>
              <Ionicons name="ellipsis-horizontal" size={22} color={t.colors.text} />
            </Pressable>
          ) : null,
      }}
    />
  );

  if (!id) {
    return (
      <Screen edges={[]} underHeader>
        {header}
        <EmptyState icon="person-outline" title="Player not found" />
      </Screen>
    );
  }
  if (loading && !profile) {
    return (
      <Screen edges={[]} underHeader>
        {header}
        <LoadingState />
      </Screen>
    );
  }
  if (error && !profile) {
    return (
      <Screen edges={[]} underHeader>
        {header}
        <ErrorState message={error} onRetry={reload} />
      </Screen>
    );
  }
  if (isBlocked) {
    return (
      <Screen edges={[]} underHeader>
        {header}
        <EmptyState
          icon="ban-outline"
          title="You blocked this player"
          message="Unblock them to see their profile and let them contact you again."
          action={<Button title="Unblock" variant="secondary" onPress={doUnblock} loading={busy} />}
        />
      </Screen>
    );
  }
  if (!profile) {
    return (
      <Screen edges={[]} underHeader>
        {header}
        <EmptyState icon="person-outline" title={T('age.hiddenProfileTitle')} message={T('age.hiddenProfileBody')} />
      </Screen>
    );
  }

  return (
    <Screen scroll edges={['bottom']} underHeader backdrop={<ProfileCover game={byId(coverGameId(games))} inset={headerHeight} />}>
      {header}
      <ProfileHeader
        profile={profile}
        gamesCount={games.length}
        nowPlaying={nowPlaying}
        rank={mainRankLabel(games, (gid) => byId(gid)?.name)}
        followers={follow?.followers}
      >
        {follow && (follow.i_follow || follow.can_follow) ? (
          // Follow first (like Reels / Shorts), then friend; Message becomes an icon to keep one row.
          <View style={styles.actions}>
            <View style={{ flex: 1 }}>
              <FollowButton profileId={id} summary={follow} onChange={setFollow} size="sm" />
            </View>
            <View style={{ flex: 1 }}>
              <FriendButton profileId={id} quiet />
            </View>
            <Button title="Message" iconOnly size="sm" icon="chatbubble-outline" variant="secondary" onPress={message} loading={messaging} />
          </View>
        ) : (
          <View style={styles.actions}>
            <View style={{ flex: 1 }}>
              <FriendButton profileId={id} />
            </View>
            <Button title="Message" icon="chatbubble-outline" variant="secondary" onPress={message} loading={messaging} style={{ flex: 1 }} />
          </View>
        )}
      </ProfileHeader>

      <ProfileSections own={false} profileId={id} clips={clips} games={games} gameIds={gameIds} steam={steam} />
      <View style={{ height: spacing.xl }} />
      <SectionHeader index={2} kicker="Keep it clean" title="Safety" />
      <View>
        <ActionRow icon="flag-outline" label="Report player" onPress={() => openReport('profile', id)} />
        <ActionRow icon="ban-outline" label={busy ? 'Blocking…' : 'Block player'} danger disabled={busy} onPress={confirmBlock} last />
      </View>
    </Screen>
  );
}

const useStyles = makeStyles((t) =>
  StyleSheet.create({
    actions: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    menuBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  }),
);
