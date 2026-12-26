import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, FlatList, Pressable, RefreshControl, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { Button, Chip, EmptyState, ErrorState, IconButton, LoadingState, Screen, ScreenHeader, Text } from '../../components/ui';
import { useLatestRef, useNow } from '../../lib/hooks';
import { openDiscord } from '../../lib/links';
import { useUnreadChats } from '../../features/chat/useUnreadChats';
import { useCommunityFeed } from '../../features/community/api';
import { KIND_FILTER_OPTIONS } from '../../features/community/format';
import { PostRow } from '../../features/community/PostRow';
import { UnderlineTabs } from '../../features/community/UnderlineTabs';
import { useGames } from '../../features/games/useGames';
import type { CommunityPostKind, CommunityPostSummary, CommunitySort } from '../../lib/types';
import { designTokens, fontSize, makeStyles, spacing, useTheme } from '../../theme';

const SORT_OPTIONS: readonly { value: CommunitySort; label: string }[] = [
  { value: 'hot', label: 'Hot' },
  { value: 'new', label: 'New' },
  { value: 'unanswered', label: 'Unanswered' },
];

function useDebounced<T>(value: T, ms = 300): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setV(value), ms);
    return () => clearTimeout(id);
  }, [value, ms]);
  return v;
}

function openNew(kind?: CommunityPostKind) {
  router.push(kind ? { pathname: '/community/new', params: { kind } } : '/community/new');
}

export default function CommunityScreen() {
  const t = useTheme();
  const unreadChats = useUnreadChats();
  const s = useStyles();
  const { byId, games } = useGames();
  const now = useNow();

  const [sort, setSort] = useState<CommunitySort>('hot');
  const [kind, setKind] = useState<CommunityPostKind | null>(null);
  const [gameId, setGameId] = useState<string | null>(null);
  const [searchText, setSearchText] = useState('');
  const search = useDebounced(searchText.trim(), 300);

  const feed = useCommunityFeed({ sort, kind, gameId, search: search || null });
  const { posts, loading, refreshing, loadingMore, error, loadMoreError, hasMore } = feed;

  // Back from posting / deleting: refresh quietly. Skip the first focus (initial load runs).
  const focusedOnce = useRef(false);
  const reloadRef = useLatestRef(feed.reloadSilently);
  useFocusEffect(
    useCallback(() => {
      if (focusedOnce.current) void reloadRef.current();
      focusedOnce.current = true;
    }, [reloadRef]),
  );

  const renderItem = useCallback(
    ({ item, index }: { item: CommunityPostSummary; index: number }) => (
      <PostRow
        item={item}
        featured={index === 0 && sort === 'hot' && !search}
        game={byId(item.post.game_id)}
        now={now}
        onPress={() => router.push({ pathname: '/community/[id]', params: { id: item.post.id } })}
      />
    ),
    // byId is recreated every render but only depends on `games`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [now, games, sort, search],
  );

  const empty = (() => {
    if (search) {
      return (
        <EmptyState
          icon="search-outline"
          title="Nothing matches that"
          message={`No posts mention "${search}". Try other words, or ask it as a question.`}
          action={<Button title="Ask a question" icon="help-circle-outline" onPress={() => openNew('question')} />}
        />
      );
    }
    if (sort === 'unanswered') {
      return (
        <EmptyState
          icon="checkmark-done-outline"
          title="No questions waiting"
          message={kind && kind !== 'question' ? 'Unanswered only lists questions. Ask one or check Hot.' : 'Ask one or check Hot.'}
          action={<Button title="Ask a question" icon="help-circle-outline" onPress={() => openNew('question')} />}
        />
      );
    }
    if (kind === 'event') {
      return (
        <EmptyState
          icon="calendar-outline"
          title="No events yet"
          message="Running a tournament, scrim night or meetup? Post it with a poster so players can join."
          action={<Button title="Post an event" icon="add" onPress={() => openNew('event')} />}
        />
      );
    }
    if (kind === 'question') {
      return (
        <EmptyState
          icon="help-circle-outline"
          title="No questions yet"
          message="Stuck on lag, settings or ranked? Ask and players will help."
          action={<Button title="Ask a question" icon="add" onPress={() => openNew('question')} />}
        />
      );
    }
    return (
      <EmptyState
        icon="newspaper-outline"
        title={gameId || kind ? 'Nothing here yet' : 'Start the conversation'}
        message="Share a take on the latest patch, a tier list or a review — or ask for help."
        action={<Button title="Share a take" icon="add" onPress={() => openNew('take')} />}
      />
    );
  })();

  // At the end of the feed (it used to sit above the tabs and push the posts down).
  const discordHint = (
    <Pressable
      onPress={() => void openDiscord()}
      accessibilityRole="link"
      accessibilityLabel="Got an idea for Vinq? Suggest it on our Discord"
      hitSlop={8}
      style={s.discordHint}
    >
      <Ionicons name="logo-discord" size={16} color={t.colors.textMuted} />
      <Text variant="caption">
        Got an idea for Vinq? <Text variant="caption" style={s.discordLink}>Suggest it on Discord</Text>
      </Text>
    </Pressable>
  );

  let body: ReactNode;
  if (loading && posts.length === 0) {
    body = <LoadingState />;
  } else if (error && posts.length === 0) {
    body = <ErrorState message={error} onRetry={() => void feed.retry()} />;
  } else {
    body = (
      <FlatList
        data={posts}
        keyExtractor={(p) => p.post.id}
        renderItem={renderItem}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        contentContainerStyle={[s.list, posts.length === 0 && { flexGrow: 1 }]}
        onEndReached={() => {
          if (hasMore && !loadMoreError) void feed.loadMore();
        }}
        onEndReachedThreshold={0.4}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => void feed.refresh()}
            tintColor={t.colors.primary}
            colors={[t.colors.primary]}
            progressBackgroundColor={t.colors.surface}
          />
        }
        ListEmptyComponent={empty}
        ListFooterComponent={
          loadingMore ? (
            <View style={s.footer}>
              <ActivityIndicator color={t.colors.primary} />
            </View>
          ) : loadMoreError ? (
            <View style={s.footer}>
              <Text variant="label" style={{ textAlign: 'center' }}>
                Couldn&apos;t load more.
              </Text>
              <Button title="Try again" variant="ghost" size="sm" onPress={() => void feed.loadMore()} />
            </View>
          ) : hasMore ? undefined : (
            discordHint
          )
        }
      />
    );
  }

  return (
    <Screen padded={false}>
      <View style={s.header}>
        <ScreenHeader
          title={t.words.community}
          kicker="Takes · questions · events"
          index={3}
          rule={false}
          right={
            <View style={s.headerActions}>
              <IconButton
                icon="paper-plane-outline"
                badge={unreadChats}
                onPress={() => router.push('/chats')}
                accessibilityLabel={unreadChats > 0 ? `Messages, ${unreadChats} unread` : 'Messages'}
              />
              <Button title="Post" icon="add" size="sm" onPress={() => openNew()} style={s.postButton} accessibilityLabel="New post" />
            </View>
          }
        />
        <UnderlineTabs options={SORT_OPTIONS} value={sort} onChange={setSort} />
      </View>

      <View style={s.controls}>
        <View style={s.searchWrap}>
          <Ionicons name="search" size={18} color={t.colors.textMuted} />
          <TextInput
            value={searchText}
            onChangeText={setSearchText}
            placeholder={`Search ${t.words.community.toLowerCase()}`}
            placeholderTextColor={t.colors.textMuted}
            selectionColor={t.colors.primary}
            cursorColor={t.colors.primary}
            style={s.searchInput}
            returnKeyType="search"
            autoCorrect={false}
            accessibilityLabel="Search posts"
          />
          {searchText ? (
            <Pressable onPress={() => setSearchText('')} hitSlop={10} accessibilityRole="button" accessibilityLabel="Clear search" style={s.clear}>
              <Ionicons name="close-circle" size={18} color={t.colors.textMuted} />
            </Pressable>
          ) : null}
        </View>
        {/* One sideways row: post type, then games. "All" clears both; a selected game taps off. */}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.chips} keyboardShouldPersistTaps="handled">
          <Chip
            label="All"
            selected={kind === null && gameId === null}
            onPress={() => {
              setKind(null);
              setGameId(null);
            }}
          />
          {KIND_FILTER_OPTIONS.map((o) => (
            <Chip key={o.value} label={o.label} selected={kind === o.value} onPress={() => setKind(kind === o.value ? null : o.value)} />
          ))}
          {games.length > 0 ? <View style={s.chipDivider} /> : null}
          {games.map((g) => {
            const on = gameId === g.id;
            return (
              <Chip
                key={g.id}
                label={`${g.emoji} ${g.name}`}
                selected={on}
                icon={on ? 'close' : undefined}
                onPress={() => setGameId(on ? null : g.id)}
              />
            );
          })}
        </ScrollView>
      </View>

      <View style={{ flex: 1 }}>{body}</View>
    </Screen>
  );
}

const useStyles = makeStyles((t) =>
  StyleSheet.create({
    header: { paddingHorizontal: spacing.lg },
    postButton: { minHeight: 44 },
    headerActions: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
    discordHint: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: spacing.xs,
      minHeight: 44,
      marginTop: spacing.md,
      marginBottom: spacing.lg,
      paddingHorizontal: spacing.lg,
    },
    discordLink: { color: designTokens(t).primaryText, textDecorationLine: 'underline' },
    controls: {
      paddingTop: spacing.md,
      paddingBottom: spacing.sm,
      gap: spacing.xs,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: designTokens(t).hairline,
    },
    // Chips scroll to the screen edges; the inset lives in the row's padding so nothing is cut off.
    chips: { gap: spacing.sm, paddingHorizontal: spacing.lg, paddingVertical: spacing.xs, alignItems: 'center' },
    chipDivider: { width: StyleSheet.hairlineWidth, alignSelf: 'stretch', marginVertical: spacing.sm, backgroundColor: designTokens(t).hairline },
    searchWrap: {
      flexDirection: 'row',
      alignItems: 'center',
      marginHorizontal: spacing.lg,
      marginBottom: spacing.xs,
      minHeight: 44,
      paddingHorizontal: spacing.md,
      gap: spacing.sm,
      backgroundColor: designTokens(t).chip.bg,
      borderRadius: designTokens(t).lang.corner === 'soft' ? 22 : t.radius.md,
    },
    searchInput: {
      flex: 1,
      minHeight: 44,
      color: t.colors.text,
      fontFamily: t.fonts.body,
      fontSize: fontSize.md,
    },
    clear: { minWidth: 28, minHeight: 28, alignItems: 'center', justifyContent: 'center' },
    list: { paddingBottom: spacing.xxl },
    footer: { paddingVertical: spacing.lg, alignItems: 'center', gap: spacing.xs },
  }),
);
