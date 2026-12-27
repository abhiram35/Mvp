// A clip shared in chat (messages.clip_id, 0039): a tall preview like a shared reel.
// Tapping opens the clip. Sensitive clips stay covered for players who hide them.
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { Pressable, StyleSheet, Text as RNText, View } from 'react-native';
import { Avatar, GradientFill } from '../../components/ui';
import { useClip } from '../clips/api';
import { clipGame, PLATFORM_LABELS, thumbnailFor } from '../clips/logic';
import { clipFileUrl } from '../clips/upload';
import type { Clip } from '../clips/types';
import { tilePalette } from '../games/art';
import { useGames } from '../games/useGames';
import { useFilteredText, usePlayerName, useSensitive } from '../../lib/safety';
import { useUserId } from '../../providers/AuthProvider';
import { useTheme } from '../../theme';

export const CLIP_CARD_W = 200;
const CLIP_CARD_H = 250;

function thumbFor(clip: Clip): string | null {
  if (clip.platform === 'upload' && clip.thumb_path) return clipFileUrl(clip.thumb_path);
  return thumbnailFor(clip);
}

function Unavailable() {
  const t = useTheme();
  return (
    <View style={[s.card, s.center, { backgroundColor: t.colors.surfaceRaised }]} accessible accessibilityLabel="Shared clip, no longer available">
      <Ionicons name="film-outline" size={28} color={t.colors.textMuted} />
      <RNText style={{ color: t.colors.textMuted, fontFamily: t.fonts.body, marginTop: 6, textAlign: 'center' }}>Clip no longer available</RNText>
    </View>
  );
}

function Loaded({ clip, onLongPress }: { clip: Clip; onLongPress?: () => void }) {
  const t = useTheme();
  const myId = useUserId();
  const clean = useFilteredText();
  const playerName = usePlayerName();
  const { byId } = useGames();
  const game = clipGame(clip, byId);
  const { cover } = useSensitive(clip.id, clip.is_sensitive, clip.author_id === myId);
  const covered = cover !== 'shown';
  const thumb = covered ? null : thumbFor(clip);
  const palette = tilePalette(game?.id ?? game?.name);
  const author = playerName(clip.author);
  const title = covered ? 'Sensitive clip' : clean(clip.title);

  return (
    <Pressable
      onPress={() => router.push({ pathname: '/clips/[id]', params: { id: clip.id } })}
      onLongPress={onLongPress}
      delayLongPress={350}
      accessibilityRole="button"
      accessibilityLabel={`Clip by ${author}: ${title}. Open`}
      style={({ pressed }) => [s.card, { backgroundColor: '#111' }, pressed && { opacity: 0.85 }]}
    >
      {thumb ? (
        <Image source={thumb} style={StyleSheet.absoluteFill} contentFit="cover" accessible={false} />
      ) : (
        <GradientFill from={covered ? '#2A2A2A' : palette.from} to={covered ? '#0E0E0E' : palette.to} />
      )}
      <View style={s.scrimTop} pointerEvents="none">
        <GradientFill from="#000000" to="#000000" fromOpacity={0.55} toOpacity={0} direction="vertical" />
      </View>
      <View style={s.scrimBottom} pointerEvents="none">
        <GradientFill from="#000000" to="#000000" fromOpacity={0} toOpacity={0.8} direction="vertical" />
      </View>

      <View style={s.top}>
        <Avatar uri={clip.author.avatar_url} name={author} size={26} />
        <RNText numberOfLines={1} style={[s.author, { fontFamily: t.fonts.bodyBold }]}>
          {author}
        </RNText>
      </View>
      <View style={s.play} pointerEvents="none">
        <Ionicons name={covered ? 'eye-off' : 'play'} size={30} color="#FFFFFF" />
      </View>
      <View style={s.bottom}>
        <RNText numberOfLines={2} style={[s.title, { fontFamily: t.fonts.bodyBold }]}>
          {title}
        </RNText>
        <RNText numberOfLines={1} style={[s.meta, { fontFamily: t.fonts.body }]}>
          {[game?.name, PLATFORM_LABELS[clip.platform]].filter(Boolean).join(' · ')}
        </RNText>
      </View>
    </Pressable>
  );
}

export function ClipShareCard({ clipId, onLongPress }: { clipId: string | null | undefined; onLongPress?: () => void }) {
  const t = useTheme();
  const { clip, loading } = useClip(clipId ?? undefined);
  if (!clipId) return <Unavailable />;
  if (!clip) {
    return loading ? <View style={[s.card, { backgroundColor: t.colors.surfaceRaised }]} accessibilityLabel="Loading clip" /> : <Unavailable />;
  }
  return <Loaded clip={clip} onLongPress={onLongPress} />;
}

const s = StyleSheet.create({
  card: { width: CLIP_CARD_W, height: CLIP_CARD_H, borderRadius: 16, overflow: 'hidden' },
  center: { alignItems: 'center', justifyContent: 'center', padding: 16 },
  scrimTop: { position: 'absolute', left: 0, right: 0, top: 0, height: 72 },
  scrimBottom: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 120 },
  top: { position: 'absolute', top: 10, left: 10, right: 10, flexDirection: 'row', alignItems: 'center', gap: 8 },
  author: { color: '#FFFFFF', fontSize: 13, flexShrink: 1, textShadowColor: 'rgba(0,0,0,0.5)', textShadowRadius: 3 },
  play: { position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, alignItems: 'center', justifyContent: 'center' },
  bottom: { position: 'absolute', left: 12, right: 12, bottom: 12, gap: 2 },
  title: { color: '#FFFFFF', fontSize: 14, lineHeight: 18 },
  meta: { color: 'rgba(255,255,255,0.78)', fontSize: 12 },
});
