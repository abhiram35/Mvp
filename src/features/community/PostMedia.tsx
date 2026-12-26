// Images and a linked tournament on a community post (migration 0026).
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button, Card, Text } from '../../components/ui';
import type { Game } from '../../lib/types';
import { designTokens, fontSize, makeStyles, spacing, useTheme } from '../../theme';
import { useGames } from '../games/useGames';
import { GameLogo } from '../games/GameLogo';
import { formatScrimTime, startsIn } from '../scrims/logic';
import { fetchEntryCounts, fetchTournament } from '../tournaments/api';
import { PHASE_LABELS, slotsLabel, tournamentPhase } from '../tournaments/logic';
import type { Tournament } from '../tournaments/types';
import { postImageUrl } from './media';

/** Feed thumbnail: the first image, with "+N" when there are more. */
export function PostImageThumb({ images }: { images: string[] }) {
  const s = useStyles();
  if (images.length === 0) return null;
  return (
    <View style={s.thumb} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Image source={{ uri: postImageUrl(images[0]) }} style={StyleSheet.absoluteFill} contentFit="cover" transition={150} recyclingKey={images[0]} />
      {images.length > 1 ? (
        <View style={s.more}>
          <Ionicons name="images-outline" size={12} color="#fff" />
          <Text style={s.moreText}>{`+${images.length - 1}`}</Text>
        </View>
      ) : null}
    </View>
  );
}

/** Post detail: one image at its own shape, or a grid; tap opens a full-screen viewer. */
export function PostGallery({ images }: { images: string[] }) {
  const s = useStyles();
  const [open, setOpen] = useState<number | null>(null);
  const [ratio, setRatio] = useState<number | null>(null);
  if (images.length === 0) return null;

  const tile = (path: string, i: number, style: object) => (
    <Pressable
      key={path}
      onPress={() => setOpen(i)}
      accessibilityRole="imagebutton"
      accessibilityLabel={`Image ${i + 1} of ${images.length}. Open full screen`}
      style={({ pressed }) => [s.tile, style, pressed && { opacity: 0.85 }]}
    >
      <Image
        source={{ uri: postImageUrl(path) }}
        style={StyleSheet.absoluteFill}
        contentFit="cover"
        transition={150}
        onLoad={images.length === 1 ? (e) => setRatio(e.source.width / Math.max(1, e.source.height)) : undefined}
      />
    </Pressable>
  );

  // One image keeps its shape, between a tall poster (4:5) and a wide shot (16:9).
  const single = Math.min(16 / 9, Math.max(4 / 5, ratio ?? 4 / 3));
  return (
    <>
      {images.length === 1 ? (
        tile(images[0], 0, { aspectRatio: single, width: '100%' })
      ) : (
        <View style={s.grid}>
          {images.map((p, i) =>
            tile(p, i, images.length === 3 && i === 0 ? { width: '100%', aspectRatio: 16 / 9 } : { width: '48.9%', aspectRatio: 1 }),
          )}
        </View>
      )}
      <ImageViewer images={images} index={open} onClose={() => setOpen(null)} />
    </>
  );
}

function ImageViewer({ images, index, onClose }: { images: string[]; index: number | null; onClose: () => void }) {
  const { width, height } = useWindowDimensions();
  const s = useStyles();
  const [page, setPage] = useState(0);
  const visible = index !== null;
  return (
    <Modal visible={visible} animationType="fade" onRequestClose={onClose} statusBarTranslucent transparent={false}>
      <View style={s.viewer}>
        {visible ? (
          <ScrollView
            horizontal
            pagingEnabled
            showsHorizontalScrollIndicator={false}
            contentOffset={{ x: (index ?? 0) * width, y: 0 }}
            onMomentumScrollEnd={(e) => setPage(Math.round(e.nativeEvent.contentOffset.x / Math.max(1, width)))}
            onLayout={() => setPage(index ?? 0)}
          >
            {images.map((p) => (
              <Image key={p} source={{ uri: postImageUrl(p) }} style={{ width, height }} contentFit="contain" />
            ))}
          </ScrollView>
        ) : null}
        <SafeAreaView style={s.viewerBar} edges={['top']} pointerEvents="box-none">
          <Text style={s.viewerCount}>{images.length > 1 ? `${page + 1} / ${images.length}` : ''}</Text>
          <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Close image" hitSlop={12} style={s.viewerClose}>
            <Ionicons name="close" size={26} color="#fff" />
          </Pressable>
        </SafeAreaView>
      </View>
    </Modal>
  );
}

interface TournamentInfo {
  tour: Tournament | null;
  teams: number;
}

/** Loads a tournament and its team count once per id. `undefined` while loading. */
export function useTournamentInfo(id: string | null | undefined): TournamentInfo | undefined {
  const [state, setState] = useState<{ id: string; info: TournamentInfo } | null>(null);
  useEffect(() => {
    if (!id) return;
    let live = true;
    Promise.all([fetchTournament(id), fetchEntryCounts([id])])
      .then(([tour, counts]) => live && setState({ id, info: { tour, teams: counts.get(id) ?? 0 } }))
      .catch(() => live && setState({ id, info: { tour: null, teams: 0 } }));
    return () => {
      live = false;
    };
  }, [id]);
  if (!id) return { tour: null, teams: 0 };
  return state?.id === id ? state.info : undefined;
}

/**
 * The tournament a post invites people to: game, name, when, how full, and a way in.
 * `info` comes from useTournamentInfo (the composer and the post share it).
 */
export function TournamentInviteCard({ info, onRemove }: { info: TournamentInfo | undefined; onRemove?: () => void }) {
  const t = useTheme();
  const s = useStyles();
  const d = designTokens(t);
  const { games } = useGames();
  if (info === undefined) {
    return (
      <Card style={s.tourCard}>
        <Text variant="caption">Loading tournament…</Text>
      </Card>
    );
  }
  const tour = info.tour;
  if (!tour) {
    return (
      <Card style={s.tourCard}>
        <View style={s.tourHead}>
          <Ionicons name="trophy-outline" size={18} color={t.colors.textMuted} />
          <Text variant="caption" style={{ flex: 1 }}>
            This tournament is no longer available.
          </Text>
          {onRemove ? <RemoveButton onPress={onRemove} /> : null}
        </View>
      </Card>
    );
  }
  const game: Game | undefined = games.find((g) => g.id === tour.game_id);
  const phase = tournamentPhase(tour);
  const open = phase === 'registration';
  const when = phase === 'registration' || phase === 'closed' ? `Starts ${startsIn(tour.starts_at)}` : formatScrimTime(tour.starts_at);
  return (
    <Card style={s.tourCard} accessibilityLabel={`Tournament: ${tour.name}. ${PHASE_LABELS[phase]}. ${when}. ${slotsLabel(info.teams, tour.max_teams)}`}>
      <View style={s.tourHead}>
        <GameLogo game={game} height={36} radius={8} />
        <View style={{ flex: 1, gap: 2 }}>
          <Text variant="label" style={{ color: open ? d.primaryText : t.colors.textMuted }}>
            {`Tournament · ${PHASE_LABELS[phase]}`}
          </Text>
          <Text variant="heading" numberOfLines={2} style={s.tourName}>
            {tour.name}
          </Text>
        </View>
        {onRemove ? <RemoveButton onPress={onRemove} /> : null}
      </View>
      <View style={s.tourFacts}>
        <Fact icon="time-outline" text={when} />
        <Fact icon="people-outline" text={slotsLabel(info.teams, tour.max_teams)} />
        {tour.prize ? <Fact icon="trophy-outline" text={tour.prize} /> : null}
      </View>
      {onRemove ? null : (
        <Button
          title={open ? 'View & join' : 'View tournament'}
          icon={open ? 'enter-outline' : 'trophy-outline'}
          size="sm"
          variant={open ? 'primary' : 'secondary'}
          onPress={() => router.push({ pathname: '/tournaments/[id]', params: { id: tour.id } })}
        />
      )}
    </Card>
  );
}

function Fact({ icon, text }: { icon: 'time-outline' | 'people-outline' | 'trophy-outline'; text: string }) {
  const t = useTheme();
  const s = useStyles();
  return (
    <View style={s.fact}>
      <Ionicons name={icon} size={14} color={t.colors.textMuted} />
      <Text variant="caption" numberOfLines={1} style={{ flexShrink: 1 }}>
        {text}
      </Text>
    </View>
  );
}

function RemoveButton({ onPress }: { onPress: () => void }) {
  const t = useTheme();
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel="Remove tournament" hitSlop={10}>
      <Ionicons name="close-circle" size={22} color={t.colors.textMuted} />
    </Pressable>
  );
}

const useStyles = makeStyles((t) =>
  StyleSheet.create({
    thumb: {
      marginTop: spacing.md,
      width: '100%',
      aspectRatio: 16 / 9,
      borderRadius: t.radius.md,
      overflow: 'hidden',
      backgroundColor: designTokens(t).surface.high,
    },
    more: {
      position: 'absolute',
      right: spacing.sm,
      bottom: spacing.sm,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      paddingHorizontal: spacing.sm,
      paddingVertical: 2,
      borderRadius: 999,
      backgroundColor: 'rgba(0,0,0,0.6)',
    },
    moreText: { color: '#fff', fontSize: fontSize.xs, fontFamily: t.fonts.bodyMedium },
    grid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs, justifyContent: 'space-between' },
    tile: { borderRadius: t.radius.md, overflow: 'hidden', backgroundColor: designTokens(t).surface.high },
    viewer: { flex: 1, backgroundColor: '#000' },
    viewerBar: {
      position: 'absolute',
      top: 0,
      left: 0,
      right: 0,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: spacing.lg,
      paddingTop: spacing.sm,
    },
    viewerCount: { color: '#fff', fontSize: fontSize.sm, fontFamily: t.fonts.bodyMedium },
    viewerClose: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
    tourCard: { gap: spacing.md },
    tourHead: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
    tourName: { fontSize: fontSize.lg },
    tourFacts: { flexDirection: 'row', flexWrap: 'wrap', columnGap: spacing.lg, rowGap: spacing.xs },
    fact: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, maxWidth: '100%' },
  }),
);
