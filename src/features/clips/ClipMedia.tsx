// The clip's media area: always dark (it's video), whatever the theme.
// YouTube → the real thumbnail; others → a theme-derived game-art gradient with a big title.
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { memo, useMemo } from 'react';
import { Pressable, StyleSheet, Text as RNText, View } from 'react-native';
import { GradientFill } from '../../components/ui';
import { useFilteredText } from '../../lib/safety';
import type { Game } from '../../lib/types';
import { useTheme } from '../../theme';
import { ClipVideo } from './ClipVideo';
import { artGradient, PLATFORM_LABELS, thumbnailFor, uploadFit, watchLabel } from './logic';
import type { Clip } from './types';
import { clipFileUrl } from './upload';

/** Text colours over media (with the scrims below they stay ≥ 4.5:1). */
export const ON_MEDIA = '#F2EFE8';
export const ON_MEDIA_MUTED = 'rgba(242,239,232,0.75)';
/** The Night clips screen background (near-black), whatever the theme. */
export const NIGHT_BG = '#0B0C0D';
/** Translucent control fill over media (play button). */
export const MEDIA_CONTROL = 'rgba(0,0,0,0.48)';
/** Translucent round fill of the right-rail buttons. */
export const RAIL_FILL = 'rgba(255,255,255,0.12)';
export const MEDIA_CHIP = 'rgba(255,255,255,0.16)';
/** Shadow behind text over a busy thumbnail (on top of the scrim). */
export const TEXT_SHADOW = { textShadowColor: 'rgba(0,0,0,0.75)', textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 3 } as const;

/** The dark base (always near-black) + accent options for game art, derived from the active theme. */
export function useMediaPalette() {
  const t = useTheme();
  return useMemo(() => {
    const base = NIGHT_BG;
    return { base, accents: [t.colors.primary, t.colors.info, t.colors.accent, t.colors.warning] as const };
  }, [t]);
}

type MediaClip = Pick<Clip, 'platform' | 'video_id' | 'title' | 'game_id'> & Partial<Pick<Clip, 'video_path' | 'thumb_path' | 'width' | 'height'>>;

export const ClipMedia = memo(function ClipMedia({
  clip,
  game,
  onPlay,
  compact,
  playOffset = 0,
  playing = false,
  onTogglePause,
}: {
  clip: MediaClip;
  game?: Game;
  /** Shows the big play button. */
  onPlay?: () => void;
  /** Smaller poster type (link preview). */
  compact?: boolean;
  /** Moves the play button up (px), to sit above the caption block. */
  playOffset?: number;
  /** Uploaded clips: plays inside the app while true (the clip on screen). */
  playing?: boolean;
  /** Uploaded clips: tapping the video pauses or resumes it. */
  onTogglePause?: () => void;
}) {
  const t = useTheme();
  const { base, accents } = useMediaPalette();
  const uploaded = clip.platform === 'upload' && !!clip.video_path;
  const thumb = clip.platform === 'upload' ? (clip.thumb_path ? clipFileUrl(clip.thumb_path) : null) : thumbnailFor(clip);
  const art = useMemo(() => artGradient(base, accents, clip.game_id ?? clip.title), [base, accents, clip.game_id, clip.title]);
  const titleSize = compact ? 26 : 44;
  const title = useFilteredText()(clip.title);

  return (
    <View style={[StyleSheet.absoluteFill, { backgroundColor: base }]}>
      {thumb ? (
        <Image
          source={{ uri: thumb }}
          style={StyleSheet.absoluteFill}
          contentFit="cover"
          transition={150}
          recyclingKey={clip.video_id}
          accessibilityIgnoresInvertColors
          accessible={false}
        />
      ) : (
        <View style={StyleSheet.absoluteFill} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <GradientFill from={art.from} to={art.to} direction="diagonal" />
          {game?.emoji ? (
            <RNText style={[styles.emoji, { fontSize: compact ? 90 : 200 }]} numberOfLines={1}>
              {game.emoji}
            </RNText>
          ) : null}
          <View style={[styles.poster, compact && { paddingHorizontal: 16, top: '14%' }]}>
            {game ? (
              <RNText style={[styles.posterKicker, { fontFamily: t.fonts.heading }]} numberOfLines={1}>
                {clip.platform === 'upload' ? game.name : `${game.name} · ${PLATFORM_LABELS[clip.platform]}`}
              </RNText>
            ) : null}
            <RNText
              numberOfLines={compact ? 2 : 4}
              style={{
                color: ON_MEDIA,
                fontFamily: t.fonts.display,
                fontSize: titleSize,
                lineHeight: Math.round(titleSize * (t.shape.headingUppercase ? 1.0 : 1.2)),
                letterSpacing: t.shape.headingLetterSpacing,
                textTransform: t.shape.headingUppercase ? 'uppercase' : 'none',
                ...TEXT_SHADOW,
              }}
            >
              {title}
            </RNText>
          </View>
        </View>
      )}

      {uploaded && clip.video_path ? (
        <>
          <ClipVideo uri={clipFileUrl(clip.video_path)} playing={playing} fit={uploadFit(clip)} />
          {onTogglePause ? (
            <Pressable
              style={StyleSheet.absoluteFill}
              onPress={onTogglePause}
              accessibilityRole="button"
              accessibilityLabel={playing ? `Pause “${title}”` : `Play “${title}”`}
            />
          ) : null}
        </>
      ) : null}

      {/* Scrims: keep the header area and the caption block readable on any thumbnail. */}
      <GradientFill from="#000000" to="#000000" fromOpacity={0.6} toOpacity={0} direction="vertical" style={styles.topScrim} />
      <GradientFill from="#000000" to="#000000" fromOpacity={0} toOpacity={0.88} direction="vertical" style={styles.bottomScrim} />

      {onPlay ? (
        <View style={[StyleSheet.absoluteFill, styles.center, { paddingBottom: playOffset }]} pointerEvents="box-none">
          <Pressable
            onPress={onPlay}
            accessibilityRole="button"
            accessibilityLabel={`Play “${title}”`}
            accessibilityHint={uploaded ? undefined : `Opens the clip: ${watchLabel(clip.platform)}`}
            hitSlop={12}
            style={({ pressed }) => [styles.play, compact && styles.playCompact, pressed && { backgroundColor: 'rgba(0,0,0,0.7)', transform: [{ scale: 0.96 }] }]}
          >
            <Ionicons name="play" size={compact ? 28 : 40} color={ON_MEDIA} style={{ marginLeft: compact ? 3 : 5 }} />
          </Pressable>
          {!compact && !uploaded ? (
            <RNText style={[styles.watch, { fontFamily: t.fonts.heading }]} accessibilityElementsHidden importantForAccessibility="no">
              {watchLabel(clip.platform)}
            </RNText>
          ) : null}
        </View>
      ) : null}
    </View>
  );
});

const styles = StyleSheet.create({
  center: { alignItems: 'center', justifyContent: 'center' },
  emoji: { position: 'absolute', right: -24, top: '8%', opacity: 0.16 },
  poster: { position: 'absolute', left: 0, right: 0, top: '16%', paddingHorizontal: 24 },
  posterKicker: { color: ON_MEDIA_MUTED, fontSize: 14, letterSpacing: 1.2, textTransform: 'uppercase', marginBottom: 8, ...TEXT_SHADOW },
  topScrim: { top: 0, bottom: undefined, height: '24%' },
  bottomScrim: { top: undefined, bottom: 0, height: '55%' },
  play: {
    width: 84,
    height: 84,
    borderRadius: 42,
    backgroundColor: MEDIA_CONTROL,
    borderWidth: 1.5,
    borderColor: 'rgba(242,239,232,0.7)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  playCompact: { width: 56, height: 56, borderRadius: 28 },
  watch: { color: ON_MEDIA, marginTop: 10, fontSize: 14, letterSpacing: 1, textTransform: 'uppercase', ...TEXT_SHADOW },
});
