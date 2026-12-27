// A player's clips on their profile: a 3-column grid like a Reels tab. Tiles show the
// thumbnail and the GG count; on your own profile they show your views instead (views are
// creator stats, readable only by you — 0042). Sensitive clips stay covered.
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text as RNText, View } from 'react-native';
import { Button, EmptyState, GradientFill, Text } from '../../components/ui';
import { errorMessage } from '../../lib/supabase';
import { useSensitive } from '../../lib/safety';
import { spacing, useTheme } from '../../theme';
import { tilePalette } from '../games/art';
import { useGames } from '../games/useGames';
import { fetchMyClipViews, fetchProfileClips, PROFILE_CLIPS_PAGE } from './api';
import { clipGame, formatCount, thumbnailFor } from './logic';
import type { Clip } from './types';
import { clipFileUrl } from './upload';

const COLUMNS = 3;
const GAP = 3;

/** Loads a player's clips (paged) and, on your own profile, your view totals. */
export function useProfileClips(authorId: string | undefined, own: boolean) {
  const [state, setState] = useState<{
    id: string | undefined;
    clips: Clip[];
    views: Map<string, number>;
    hasMore: boolean;
    error: string | null;
    loaded: boolean;
  }>({ id: authorId, clips: [], views: new Map(), hasMore: false, error: null, loaded: false });
  const [loadingMore, setLoadingMore] = useState(false);
  const req = useRef(0);

  const withViews = useCallback(
    async (clips: Clip[]) => (own ? fetchMyClipViews(clips.map((c) => c.id)) : new Map<string, number>()),
    [own],
  );

  const reload = useCallback(() => {
    if (!authorId) return;
    const rid = ++req.current;
    fetchProfileClips(authorId).then(
      async (clips) => {
        const views = await withViews(clips);
        if (rid !== req.current) return;
        setState({ id: authorId, clips, views, hasMore: clips.length === PROFILE_CLIPS_PAGE, error: null, loaded: true });
      },
      (e: unknown) => {
        if (rid !== req.current) return;
        setState((s) => ({ ...s, id: authorId, error: errorMessage(e), loaded: true }));
      },
    );
  }, [authorId, withViews]);

  useEffect(() => {
    reload();
  }, [reload]);

  const current = state.id === authorId ? state : null;

  const loadMore = useCallback(async () => {
    if (!authorId || !current || !current.hasMore || loadingMore) return;
    const last = current.clips[current.clips.length - 1];
    if (!last) return;
    setLoadingMore(true);
    try {
      const more = await fetchProfileClips(authorId, last.created_at);
      const views = await withViews(more);
      setState((s) => {
        if (s.id !== authorId) return s;
        const seen = new Set(s.clips.map((c) => c.id));
        return {
          ...s,
          clips: [...s.clips, ...more.filter((c) => !seen.has(c.id))],
          views: new Map([...s.views, ...views]),
          hasMore: more.length === PROFILE_CLIPS_PAGE,
        };
      });
    } catch {
      // keep what we have; the button stays so they can try again
    } finally {
      setLoadingMore(false);
    }
  }, [authorId, current, loadingMore, withViews]);

  return {
    clips: current?.clips ?? [],
    views: current?.views ?? new Map<string, number>(),
    loaded: !!current?.loaded,
    error: current?.error ?? null,
    hasMore: !!current?.hasMore,
    loadingMore,
    loadMore,
    reload,
  };
}

function Tile({ clip, own, views, size }: { clip: Clip; own: boolean; views: number | undefined; size: { w: number; h: number } }) {
  const t = useTheme();
  const { byId } = useGames();
  const game = clipGame(clip, byId);
  const { cover } = useSensitive(clip.id, clip.is_sensitive, own);
  const covered = cover !== 'shown';
  const thumb = covered ? null : clip.platform === 'upload' && clip.thumb_path ? clipFileUrl(clip.thumb_path) : thumbnailFor(clip);
  const palette = tilePalette(game?.id ?? game?.name);
  const count = own ? views ?? 0 : clip.gg_count;

  return (
    <Pressable
      onPress={() => router.push({ pathname: '/clips/[id]', params: { id: clip.id } })}
      accessibilityRole="button"
      accessibilityLabel={`${covered ? 'Sensitive clip' : clip.title}. ${own ? `${count} views` : `${count} GGs`}. Open`}
      style={({ pressed }) => [{ width: size.w, height: size.h, backgroundColor: '#111', overflow: 'hidden' }, pressed && { opacity: 0.8 }]}
    >
      {thumb ? (
        <Image source={thumb} style={StyleSheet.absoluteFill} contentFit="cover" transition={150} recyclingKey={clip.id} accessible={false} />
      ) : (
        <GradientFill from={covered ? '#2A2A2A' : palette.from} to={covered ? '#0E0E0E' : palette.to} />
      )}
      {covered ? (
        <View style={s.center}>
          <Ionicons name="eye-off" size={22} color="#FFFFFF" />
        </View>
      ) : !thumb ? (
        <View style={s.center}>
          <RNText numberOfLines={3} style={[s.tileTitle, { fontFamily: t.fonts.heading }]}>
            {clip.title}
          </RNText>
        </View>
      ) : null}
      <View style={s.scrim} pointerEvents="none">
        <GradientFill from="#000000" to="#000000" fromOpacity={0} toOpacity={0.7} direction="vertical" />
      </View>
      <View style={s.meta} pointerEvents="none">
        {own ? <Ionicons name="eye-outline" size={13} color="#FFFFFF" /> : <RNText style={[s.gg, { fontFamily: t.fonts.heading }]}>GG</RNText>}
        <RNText style={[s.count, { fontFamily: t.fonts.bodyBold }]}>{formatCount(count)}</RNText>
      </View>
      {clip.platform === 'upload' ? null : (
        <View style={s.platform} pointerEvents="none">
          <Ionicons name={clip.platform === 'youtube' ? 'logo-youtube' : clip.platform === 'twitch' ? 'logo-twitch' : 'play-circle'} size={13} color="#FFFFFF" />
        </View>
      )}
    </Pressable>
  );
}

export function ProfileClipsGrid({
  data,
  own,
  initial = 6,
}: {
  data: ReturnType<typeof useProfileClips>;
  own: boolean;
  /** Clips shown before "Show all". */
  initial?: number;
}) {
  const [width, setWidth] = useState(0);
  const [showAll, setShowAll] = useState(false);
  const tileW = width > 0 ? Math.floor((width - GAP * (COLUMNS - 1)) / COLUMNS) : 0;
  const size = { w: tileW, h: Math.round(tileW * (4 / 3)) };

  if (!data.loaded) {
    return <View style={{ height: 160 }} accessibilityLabel="Loading clips" />;
  }
  if (data.error && data.clips.length === 0) {
    return <EmptyState icon="cloud-offline-outline" title="Couldn't load clips" message={data.error} action={<Button title="Try again" variant="secondary" onPress={data.reload} />} />;
  }
  if (data.clips.length === 0) {
    return own ? (
      <EmptyState
        icon="film-outline"
        title="Share your first clip"
        message="Your clips show up here for everyone who visits your profile."
        action={<Button title="Post a clip" icon="add" onPress={() => router.push('/clips/new')} />}
      />
    ) : (
      <EmptyState icon="film-outline" title="No clips yet" message="When they post clips, you'll see them here." />
    );
  }

  return (
    <View>
      <View style={s.grid} onLayout={(e) => setWidth(Math.round(e.nativeEvent.layout.width))}>
        {tileW > 0
          ? (showAll ? data.clips : data.clips.slice(0, initial)).map((c) => (
              <Tile key={c.id} clip={c} own={own} views={data.views.get(c.id)} size={size} />
            ))
          : null}
      </View>
      {!showAll && (data.clips.length > initial || data.hasMore) ? (
        <Button
          title={`Show all ${data.clips.length}${data.hasMore ? '+' : ''} clips`}
          variant="ghost"
          onPress={() => setShowAll(true)}
          style={{ marginTop: spacing.sm }}
        />
      ) : null}
      {showAll && data.hasMore ? (
        <Button title="Show more" variant="ghost" onPress={() => void data.loadMore()} loading={data.loadingMore} style={{ marginTop: spacing.sm }} />
      ) : null}
      {own ? (
        <Text variant="caption" muted style={{ marginTop: spacing.sm }}>
          Views are only shown to you. Visitors see GGs.
        </Text>
      ) : null}
    </View>
  );
}

const s = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: GAP, borderRadius: 12, overflow: 'hidden' },
  center: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', padding: 8 },
  tileTitle: { color: '#FFFFFF', fontSize: 14, textAlign: 'center' },
  scrim: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 48 },
  meta: { position: 'absolute', left: 6, bottom: 6, flexDirection: 'row', alignItems: 'center', gap: 4 },
  gg: { color: '#FFFFFF', fontSize: 11 },
  count: { color: '#FFFFFF', fontSize: 12 },
  platform: { position: 'absolute', top: 6, right: 6, opacity: 0.9 },
});
