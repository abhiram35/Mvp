// Clips tab (the app opens here): the "Night" feed, one full-screen clip per page, like Reels.
// The media fills the screen; the top bar (post, title, search) floats on a dark scrim.
// Always dark (it's video) whatever the theme; the accent and fonts still come from the theme.
// The friends row and the Chats shortcut left this screen (Chats lives in the Play hub's player bar).
import { router, useIsFocused } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text as RNText,
  View,
  type LayoutChangeEvent,
  type ListRenderItem,
  type ListViewToken,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useClipFeed } from '../../features/clips/api';
import { useRecordView } from '../../features/creator/api';
import { ClipPage, type ClipPageActions } from '../../features/clips/ClipPage';
import { NIGHT_BG, ON_MEDIA } from '../../features/clips/ClipMedia';
import { CommentsSheet } from '../../features/clips/Comments';
import { FeedLoading, FeedMessage, FeedTitle, TopIconButton, useOnline } from '../../features/clips/FeedChrome';
import { clipGame, DEFAULT_FEED, emptyFeedCopy } from '../../features/clips/logic';
import { useToast } from '../../features/clips/Toast';
import { emptyClipsCta } from '../../features/startHere/logic';
import { StartHereCard } from '../../features/startHere/StartHereCard';
import { useStartHere } from '../../features/startHere/useStartHere';
import type { Clip, ClipFeed } from '../../features/clips/types';
import { useClipActions } from '../../features/clips/useClipActions';
import { useUnreadChats } from '../../features/chat/useUnreadChats';
import { useReducedMotion } from '../../features/duo/motion';
import { useGames } from '../../features/games/useGames';
import { shortGameName } from '../../features/space/logic';
import { useSpace } from '../../features/space/SpaceProvider';
import { useT } from '../../lib/i18n';
import { useNow } from '../../lib/hooks';
import { useUserId } from '../../providers/AuthProvider';
import { spacing, useTheme } from '../../theme';

const VIEWABILITY = { itemVisiblePercentThreshold: 60 };

export default function ClipsScreen() {
  const t = useTheme();
  const T = useT();
  const s = styles;
  const unreadChats = useUnreadChats();
  const myId = useUserId();
  const reduced = useReducedMotion();
  const online = useOnline();
  const now = useNow();
  const { byId } = useGames();
  const { state: startHere, mainGameName, dismiss: dismissStartHere } = useStartHere();

  // One feed: "For you" already includes friends' and tournament clips (the Squad / Cups tabs were removed).
  const feed: ClipFeed = DEFAULT_FEED;
  // Game Spaces: clips of the game you're in; the title switches to all games (until you change space).
  const space = useSpace();
  const [allFor, setAllFor] = useState<string | null>(null);
  const showAll = !!space.gameId && allFor === space.gameId;
  const clipGameId = showAll ? null : space.gameId;
  const { clips, loading, refreshing, loadingMore, hasMore, error, moreError, refresh, retry, loadMore } = useClipFeed(feed, clipGameId);
  const toggleScope = useCallback(() => setAllFor((cur) => (cur === space.gameId ? null : space.gameId)), [space.gameId]);
  const [pageHeight, setPageHeight] = useState(0);
  const [active, setActive] = useState(0);
  // Uploaded clips play only while this tab is on screen.
  const focused = useIsFocused();
  const list = useRef<FlatList<Clip>>(null);
  const activeRef = useRef(0);
  useEffect(() => {
    activeRef.current = active;
  }, [active]);

  // Pages are pageHeight tall: when it changes after render (banner shown/hidden, rotation),
  // re-align so the current clip still fills the screen.
  useEffect(() => {
    if (pageHeight > 0) list.current?.scrollToOffset({ offset: activeRef.current * pageHeight, animated: false });
  }, [pageHeight]);
  const [commentsFor, setCommentsFor] = useState<Clip | null>(null);
  // A view counts after 3 s on screen (creator stats, 0040).
  const onScreen = clips[active];
  useRecordView(onScreen?.id, focused && !commentsFor, onScreen?.author_id === myId);

  const { show: toast, node: toastNode } = useToast(100);
  const { play, gg, share, squadUp, more, openAuthor, squad, shareSheet } = useClipActions(toast);
  const comments = useCallback((clip: Clip) => setCommentsFor(clip), []);
  // One stable object for the memoised pages (every callback in it is stable).
  const pageActions = useMemo<ClipPageActions>(
    () => ({ play, gg, comments, share, squadUp, more, openAuthor }),
    [play, gg, comments, share, squadUp, more, openAuthor],
  );

  const onLayout = useCallback((e: LayoutChangeEvent) => {
    const h = Math.round(e.nativeEvent.layout.height);
    setPageHeight((prev) => (prev === h ? prev : h));
  }, []);

  const onViewable = useCallback(({ viewableItems }: { viewableItems: ListViewToken[] }) => {
    const first = viewableItems.find((v) => v.isViewable && v.index != null);
    if (first?.index != null) setActive(first.index);
  }, []);

  const total = clips.length;
  const renderItem: ListRenderItem<Clip> = useCallback(
    ({ item, index }) => (
      <ClipPage
        clip={item}
        height={pageHeight}
        game={clipGame(item, byId)}
        mine={item.author_id === myId}
        progress={total > 1 ? (index + 1) / (hasMore ? total + 1 : total) : undefined}
        squadState={squad[item.author_id]}
        actions={pageActions}
        reduced={reduced}
        now={now}
        active={focused && index === active}
      />
    ),
    [pageHeight, byId, myId, total, hasMore, squad, pageActions, reduced, now, focused, active],
  );

  const getItemLayout = useCallback(
    (_: ArrayLike<Clip> | null | undefined, index: number) => ({ length: pageHeight, offset: pageHeight * index, index }),
    [pageHeight],
  );

  const empty = emptyFeedCopy(feed);
  const emptyCta = emptyClipsCta(mainGameName);
  const post = useCallback(() => router.push('/clips/new'), []);
  // Searching lives in Community (the home tab).
  const search = useCallback(() => router.push('/'), []);

  let body: ReactNode;
  if (loading && clips.length === 0) {
    body = <FeedLoading label={T('clips.loading')} />;
  } else if (error && clips.length === 0) {
    body = (
      <FeedMessage
        alert
        icon="cloud-offline-outline"
        title={online ? T('clips.errorTitle') : T('clips.offlineTitle')}
        message={online ? error : T('clips.offlineMessage')}
        actionLabel={T('common.tryAgain')}
        actionIcon="refresh"
        onAction={retry}
      />
    );
  } else if (clips.length === 0) {
    body = (
      <ScrollView
        contentContainerStyle={{ flexGrow: 1, paddingTop: 96 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor="#FFFFFF" colors={[t.colors.primary]} />}
      >
        {/* New player with nothing to watch: the guided first actions, dismissible. */}
        <StartHereCard state={startHere} onDismiss={dismissStartHere} />
        {clipGameId && space.game ? (
          <FeedMessage
            icon="film-outline"
            title={`No ${shortGameName(space.game)} clips yet`}
            message="Be the first to post one, or watch clips from every game."
            actionLabel="Watch all games"
            actionIcon="refresh"
            onAction={toggleScope}
          />
        ) : (
          <FeedMessage
            icon="film-outline"
            title={empty.title}
            message={feed === 'for_you' ? emptyCta.line : empty.message}
            actionLabel={emptyCta.cta}
            actionIcon="add"
            onAction={post}
          />
        )}
      </ScrollView>
    );
  } else if (pageHeight > 0) {
    body = (
      <>
        <FlatList
          ref={list}
          key={`${feed}-${clipGameId ?? 'all'}`}
          data={clips}
          keyExtractor={(c) => c.id}
          renderItem={renderItem}
          getItemLayout={getItemLayout}
          pagingEnabled
          decelerationRate="fast"
          showsVerticalScrollIndicator={false}
          windowSize={3}
          initialNumToRender={2}
          maxToRenderPerBatch={2}
          removeClippedSubviews
          onViewableItemsChanged={onViewable}
          viewabilityConfig={VIEWABILITY}
          onEndReached={() => void loadMore()}
          onEndReachedThreshold={2}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor="#FFFFFF" colors={[t.colors.primary]} />}
          accessibilityLabel={T('clips.feedClipsA11y', { feed: T(`clips.feed.${feed}` as const) })}
        />
        {loadingMore && active >= total - 2 ? (
          <View style={s.moreHost} pointerEvents="none">
            <View style={s.morePill}>
              <ActivityIndicator color={ON_MEDIA} size="small" />
            </View>
          </View>
        ) : null}
        {moreError && active >= total - 1 ? (
          <View style={s.moreHost}>
            <Pressable onPress={() => void loadMore()} accessibilityRole="button" style={[s.morePill, { paddingHorizontal: spacing.lg, minHeight: 44, borderRadius: 22 }]}>
              <RNText style={{ color: ON_MEDIA, fontFamily: t.fonts.body }}>{T('clips.loadMoreFailed')}</RNText>
            </Pressable>
          </View>
        ) : null}
      </>
    );
  }

  return (
    <View style={s.screen}>
      {/* The feed area is the whole screen (down to the tab bar); the top bar floats over it.
          Its layout drives the page height, so each clip is exactly one screen. */}
      <View style={{ flex: 1 }} onLayout={onLayout}>
        {body}
        {toastNode}
        {shareSheet}
      </View>

      {/* edges top: under the BannedBanner (which pads the top inset itself) this only pads
          what still overlaps, instead of the raw inset. */}
      <SafeAreaView edges={['top']} style={s.topBar} pointerEvents="box-none">
        <View style={s.topRow} pointerEvents="box-none">
          {/* Same width on both sides keeps the title centred. */}
          <View style={s.side}>
            <TopIconButton icon="add" label={T('clips.post')} onPress={post} />
          </View>
          <FeedTitle
            label={clipGameId && space.game ? `${shortGameName(space.game)} clips` : undefined}
            onPress={space.gameId ? toggleScope : undefined}
            hint={showAll ? 'Shows only clips from your game space' : 'Shows clips from every game'}
          />
          <View style={[s.side, s.sideRight]}>
            <TopIconButton icon="search" label={T('clips.search')} onPress={search} />
            <TopIconButton icon="paper-plane-outline" label="Messages" badge={unreadChats} onPress={() => router.push('/chats')} />
          </View>
        </View>
      </SafeAreaView>

      <CommentsSheet clip={commentsFor} myId={myId} onClose={() => setCommentsFor(null)} />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: NIGHT_BG },
  topBar: { position: 'absolute', top: 0, left: 0, right: 0 },
  topRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 10, paddingTop: 6 },
  side: { width: 88, flexDirection: 'row' },
  sideRight: { justifyContent: 'flex-end' },
  moreHost: { position: 'absolute', left: 0, right: 0, bottom: 28, alignItems: 'center' },
  morePill: { minHeight: 36, minWidth: 36, borderRadius: 18, paddingHorizontal: spacing.sm, backgroundColor: 'rgba(0,0,0,0.6)', alignItems: 'center', justifyContent: 'center' },
});
