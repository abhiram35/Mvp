// One-time welcome for new players (see features/onboarding/welcome): people to add, who's on now
// and what's popular, so the first minutes aren't empty screens. Flat, no boxes.
import { router } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Button, Screen, ScreenHeader, Text } from '../components/ui';
import { fetchCommunityPostsPage } from '../features/community/posts';
import { PostRow } from '../features/community/PostRow';
import { useFriendships } from '../features/friends/hooks';
import { SuggestedFriends } from '../features/friends/SuggestedFriends';
import { useFriendSuggestions } from '../features/friends/suggestions';
import { useGames } from '../features/games/useGames';
import { markWelcomeSeen } from '../features/onboarding/welcome';
import { PlayNowSection } from '../features/playnow/PlayNowSection';
import type { CommunityPostSummary, Friendship } from '../lib/types';
import { useAuth } from '../providers/AuthProvider';
import { designTokens, fontSize, makeStyles, spacing, useTheme } from '../theme';

export default function WelcomeScreen() {
  const s = useStyles();
  const t = useTheme();
  const { session, profile } = useAuth();
  const myId = session?.user.id ?? null;
  const { byId } = useGames();
  const { items, loading, error, reload } = useFriendships();
  const suggestions = useFriendSuggestions(myId);
  const [posts, setPosts] = useState<CommunityPostSummary[]>([]);

  const friendshipsById = useMemo<ReadonlyMap<string, Friendship> | null>(
    () => ((loading && items.length === 0) || (error && items.length === 0) ? null : new Map(items.map((i) => [i.profile.id, i.friendship]))),
    [items, loading, error],
  );

  useEffect(() => {
    if (myId) markWelcomeSeen(myId);
  }, [myId]);

  useEffect(() => {
    let live = true;
    fetchCommunityPostsPage({ sort: 'hot', kind: null, gameId: null, search: '' }, null, 3)
      .then((page) => live && setPosts(page.items.slice(0, 3)))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);

  const done = () => router.replace('/');
  const first = profile?.display_name?.split(' ')[0];

  return (
    <Screen scroll padded={false}>
      <View style={s.pad}>
        <ScreenHeader title={first ? `Welcome, ${first}` : 'Welcome to Vinq'} subtitle="A few ways to find your squad today." />
      </View>

      <Text variant="heading" style={[s.section, s.pad]} accessibilityRole="header">
        Add a few players
      </Text>
      {suggestions.items.length > 0 ? (
        <SuggestedFriends
          myId={myId}
          items={suggestions.items}
          friendships={friendshipsById}
          reloadFriendships={reload}
          onDismiss={suggestions.dismiss}
          onSeeAll={() => router.push('/friends')}
          showHeader={false}
        />
      ) : (
        <Text variant="caption" style={[s.pad, s.hint]}>
          {suggestions.loading ? 'Finding players for you…' : 'Find players who play your games in Friends → Find.'}
        </Text>
      )}

      <View style={[s.pad, { marginTop: spacing.lg }]}>
        <PlayNowSection title="Say you're on" />
      </View>

      {posts.length > 0 ? (
        <>
          <Text variant="heading" style={[s.section, s.pad]} accessibilityRole="header">
            Join the conversation
          </Text>
          {posts.map((p) => (
            <PostRow
              key={p.post.id}
              item={p}
              game={p.post.game_id ? byId(p.post.game_id) : undefined}
              onPress={() => router.push({ pathname: '/community/[id]', params: { id: p.post.id } })}
            />
          ))}
        </>
      ) : null}

      <View style={[s.pad, s.footer]}>
        <Button title="Let's go" icon="arrow-forward" onPress={done} />
        <Text variant="caption" style={{ textAlign: 'center', marginTop: spacing.sm, color: t.colors.textMuted }}>
          You can find all of this later in Play and Friends.
        </Text>
      </View>
    </Screen>
  );
}

const useStyles = makeStyles((t) =>
  StyleSheet.create({
    pad: { paddingHorizontal: spacing.lg },
    section: { marginTop: spacing.xl, marginBottom: spacing.sm, fontSize: fontSize.lg, textTransform: 'none', letterSpacing: 0, color: t.colors.text },
    hint: { marginBottom: spacing.sm },
    footer: {
      marginTop: spacing.xl,
      paddingTop: spacing.lg,
      paddingBottom: spacing.xxl,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: designTokens(t).hairline,
    },
  }),
);
