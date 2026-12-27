import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, FlatList, Platform, Pressable, RefreshControl, StyleSheet, TextInput, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ThemeEmblem } from '../../components/fx';
import { Button, EmptyState, ErrorState, IconButton, LoadingState, Screen, ScreenHeader, Text } from '../../components/ui';
import { ActivityButton } from '../../features/activity/ActivityButton';
import { useLatestRef, useNow } from '../../lib/hooks';
import { openDiscord } from '../../lib/links';
import { useUnreadChats } from '../../features/chat/useUnreadChats';
import { useCommunityFeed } from '../../features/community/api';
import { FeedPost } from '../../features/community/FeedPost';
import { OnNowRow } from '../../features/playnow/OnNowRow';
import { UnderlineTabs } from '../../features/community/UnderlineTabs';
import { useGames } from '../../features/games/useGames';
import { pulseLine, shortGameName, spaceMoment } from '../../features/space/logic';
import { GameRail, HudStrip, SpaceBackdrop } from '../../features/space/SpaceHub';
import { useSpace } from '../../features/space/SpaceProvider';
import { usePulse } from '../../features/space/usePulse';
import { COMMUNITY_KIND_LABELS, type CommunityPostKind, type CommunityPostSummary, type CommunitySort } from '../../lib/types';
import { designTokens, fontSize, makeStyles, spacing, useTheme } from '../../theme';

type FeedTab = 'hot' | 'new' | 'qa';
const TAB_OPTIONS: readonly { value: FeedTab; label: string }[] = [
  { value: 'hot', label: 'For you' },
  { value: 'new', label: 'Latest' },
  { value: 'qa', label: 'Q&A' },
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

  const [tab, setTab] = useState<FeedTab>('hot');
  /** Q&A tab only: questions nobody has answered yet. */
  const [unansweredOnly, setUnansweredOnly] = useState(false);
  const [pickedKind, setKind] = useState<CommunityPostKind | null>(null);
  // Q&A is questions, newest first (or unanswered); the other tabs use the tapped type filter.
  const sort: CommunitySort = tab === 'qa' ? (unansweredOnly ? 'unanswered' : 'new') : tab;
  const kind: CommunityPostKind | null = tab === 'qa' ? 'question' : pickedKind;
  // Game Spaces: the feed follows the game you're in (the rail at the top switches it).
  const space = useSpace();
  const gameId = space.gameId;
  const { pulse, refresh: refreshPulse } = usePulse(gameId);
  const [headerH, setHeaderH] = useState(0);
  const insets = useSafeAreaInsets();
  const { width: screenW } = useWindowDimensions();
  const [searchText, setSearchText] = useState('');
  /** Search is behind the header's search icon; open, it takes the sort tabs' place. */
  const [searchOpen, setSearchOpen] = useState(false);
  const search = useDebounced(searchText.trim(), 300);

  // Tapping a post's type or game filters the feed; tapping it again (or the ✕) clears it.
  const filterKind = useCallback((k: CommunityPostKind) => setKind((cur) => (cur === k ? null : k)), []);
  // Tapping a post's game jumps into that game's space (tapping it again goes back to All).
  const setSpace = space.setGameId;
  const filterGame = useCallback((id: string) => setSpace(gameId === id ? null : id), [setSpace, gameId]);
  const closeSearch = () => {
    setSearchText('');
    setSearchOpen(false);
  };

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
    ({ item }: { item: CommunityPostSummary }) => (
      <FeedPost
        item={item}
        game={byId(item.post.game_id)}
        now={now}
        onFilterKind={tab === 'qa' ? undefined : filterKind}
        onFilterGame={filterGame}
        activeKind={tab === 'qa' ? null : kind}
        activeGameId={gameId}
      />
    ),
    // byId is recreated every render but only depends on `games`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [now, games, tab, kind, gameId, filterKind, filterGame],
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
          message="Every question has an answer. Ask one, or help out in For you."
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
        initialNumToRender={6}
        maxToRenderPerBatch={6}
        windowSize={9}
        removeClippedSubviews={Platform.OS === 'android'}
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
            onRefresh={() => {
              void feed.refresh();
              void refreshPulse();
            }}
            tintColor={t.colors.primary}
            colors={[t.colors.primary]}
            progressBackgroundColor={t.colors.surface}
          />
        }
        ListEmptyComponent={empty}
        ListHeaderComponent={
          tab === 'qa' ? (
            <View style={s.qaBar}>
              {([false, true] as const).map((only) => (
                <Pressable
                  key={String(only)}
                  onPress={() => setUnansweredOnly(only)}
                  accessibilityRole="button"
                  accessibilityState={{ selected: unansweredOnly === only }}
                  hitSlop={8}
                  style={[s.qaOption, unansweredOnly === only && { backgroundColor: designTokens(t).chip.bg }]}
                >
                  <Text variant="label" style={{ color: unansweredOnly === only ? t.colors.text : t.colors.textMuted }}>
                    {only ? 'Unanswered' : 'All questions'}
                  </Text>
                </Pressable>
              ))}
            </View>
          ) : !search && !pickedKind ? (
            <View>
              <View style={s.hub}>
                <View style={s.hubTop}>
                  {/* Above the emblem: rounds fly past behind the words. */}
                  <View style={{ flex: 1, zIndex: 1 }}>
                    <Text variant="heading" numberOfLines={2}>
                      {space.game ? `${spaceMoment()} in ${shortGameName(space.game)}` : `${spaceMoment()} on Vinq`}
                    </Text>
                    <Text variant="caption" style={{ marginTop: 2, color: t.colors.textMuted }}>
                      {pulseLine(pulse)}
                    </Text>
                  </View>
                  <ThemeEmblem room={screenW - 2 * spacing.lg - 112} />
                </View>
                <HudStrip pulse={pulse} gameId={gameId} />
              </View>
              <OnNowRow gameId={gameId} />
            </View>
          ) : undefined
        }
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

  const filters: { key: string; label: string; clear: () => void }[] = [
    ...(tab !== 'qa' && pickedKind ? [{ key: 'kind', label: `${COMMUNITY_KIND_LABELS[pickedKind]}s`, clear: () => setKind(null) }] : []),
  ];

  return (
    <Screen padded={false} fx="rifle" backdrop={<SpaceBackdrop game={space.game} height={insets.top + (headerH || 160)} />}>
      {/* The art behind it is sized to the header, so its fade ends exactly where the feed starts. */}
      <View style={s.header} onLayout={(e) => setHeaderH(Math.round(e.nativeEvent.layout.height))}>
        <ScreenHeader
          title={space.game ? shortGameName(space.game) : t.words.community}
          right={
            <View style={s.headerActions}>
              <IconButton
                icon={searchOpen ? 'search' : 'search-outline'}
                onPress={() => (searchOpen ? closeSearch() : setSearchOpen(true))}
                accessibilityLabel={searchOpen ? 'Close search' : 'Search posts'}
              />
              <ActivityButton />
              <IconButton
                icon="paper-plane-outline"
                badge={unreadChats}
                onPress={() => router.push('/chats')}
                accessibilityLabel={unreadChats > 0 ? `Messages, ${unreadChats} unread` : 'Messages'}
              />
              <IconButton icon="add-circle-outline" onPress={() => openNew(tab === 'qa' ? 'question' : undefined)} accessibilityLabel={tab === 'qa' ? 'Ask a question' : 'New post'} />
            </View>
          }
        />
        {searchOpen ? (
          <View style={s.searchRow}>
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
                autoFocus
                accessibilityLabel="Search posts"
              />
              {searchText ? (
                <Pressable onPress={() => setSearchText('')} hitSlop={10} accessibilityRole="button" accessibilityLabel="Clear search" style={s.clear}>
                  <Ionicons name="close-circle" size={18} color={t.colors.textMuted} />
                </Pressable>
              ) : null}
            </View>
            <Pressable onPress={closeSearch} hitSlop={8} accessibilityRole="button" accessibilityLabel="Cancel search" style={s.cancel}>
              <Text variant="label" style={{ color: t.colors.text }}>
                Cancel
              </Text>
            </Pressable>
          </View>
        ) : (
          <>
            <GameRail games={space.myGames} value={gameId} onChange={space.setGameId} />
            <UnderlineTabs options={TAB_OPTIONS} value={tab} onChange={setTab} />
          </>
        )}
      </View>

      {filters.length > 0 ? (
        <View style={s.filters} accessibilityLiveRegion="polite">
          <Text variant="caption">Showing</Text>
          {filters.map((f) => (
            <Pressable
              key={f.key}
              onPress={f.clear}
              hitSlop={10}
              accessibilityRole="button"
              accessibilityLabel={`Showing ${f.label}. Remove filter`}
              style={s.filter}
            >
              <Text variant="label" style={s.filterText}>
                {f.label}
              </Text>
              <Ionicons name="close" size={14} color={t.colors.text} />
            </Pressable>
          ))}
        </View>
      ) : null}

      <View style={s.body}>{body}</View>
    </Screen>
  );
}

const useStyles = makeStyles((t) =>
  StyleSheet.create({
    header: { paddingHorizontal: spacing.lg, overflow: 'hidden' },
    hub: { paddingHorizontal: spacing.lg, paddingTop: spacing.md },
    hubTop: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 48 },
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
    searchRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingBottom: spacing.sm },
    searchWrap: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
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
    cancel: { minHeight: 44, justifyContent: 'center' },
    qaBar: { flexDirection: 'row', gap: spacing.sm, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm },
    qaOption: { minHeight: 36, paddingHorizontal: spacing.md, borderRadius: 18, justifyContent: 'center' },
    filters: {
      flexDirection: 'row',
      alignItems: 'center',
      flexWrap: 'wrap',
      gap: spacing.md,
      paddingHorizontal: spacing.lg,
      paddingVertical: spacing.sm,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: designTokens(t).hairline,
    },
    filter: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 32 },
    filterText: { color: t.colors.text, fontFamily: t.fonts.bodyBold },
    body: { flex: 1 },
    list: { paddingBottom: spacing.xxl },
    footer: { paddingVertical: spacing.lg, alignItems: 'center', gap: spacing.xs },
  }),
);
