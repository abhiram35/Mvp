// One full-screen clip ("Night" layout): dark media behind everything, right rail (GG, comments,
// share, more) bottom-right, caption bottom-left (author + squad-up pill, title, meta) and a
// 2px accent progress line at the very bottom (right above the tab bar).
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { memo, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text as RNText, View } from 'react-native';
import { Avatar } from '../../components/ui';
import { useT } from '../../lib/i18n';
import type { Game } from '../../lib/types';
import { isHiddenPlayer } from '../../lib/players';
import { useFilteredText, usePlayerName, useSensitive } from '../../lib/safety';
import { SensitiveCover } from '../safety/SensitiveCover';
import { spacing, useTheme } from '../../theme';
import { useLiveClip, useMyClipViews } from './api';
import { ClipMedia, ON_MEDIA, ON_MEDIA_MUTED, TEXT_SHADOW, useMediaPalette } from './ClipMedia';
import { agoLabel, formatCount, PLATFORM_LABELS, progressPercent, timeAgo } from './logic';
import { RailButton } from './RailButton';
import type { Clip } from './types';
import type { SquadUpState } from './useClipActions';

export interface ClipPageActions {
  play: (clip: Clip) => void;
  gg: (clip: Clip) => void;
  comments: (clip: Clip) => void;
  share: (clip: Clip) => void;
  squadUp: (clip: Clip) => void;
  more: (clip: Clip) => void;
  openAuthor: (clip: Clip) => void;
}

/** Roughly the caption block's height: the play button sits above it. */
const CAPTION_BLOCK = 120;

export const ClipPage = memo(function ClipPage({
  clip: baseClip,
  height,
  game,
  mine,
  progress,
  squadState,
  actions,
  reduced,
  now,
  showCaption,
  active = false,
}: {
  clip: Clip;
  height: number;
  game?: Game;
  mine: boolean;
  /** 0–1 position of this clip in the loaded feed (2px line at the bottom). Omit to hide. */
  progress?: number;
  squadState?: SquadUpState;
  actions: ClipPageActions;
  reduced: boolean;
  now: number;
  /** Shows the clip's caption text under the title (the single-clip page). */
  showCaption?: boolean;
  /** This clip is the one on screen (uploaded clips play only then). */
  active?: boolean;
}) {
  const t = useTheme();
  const T = useT();
  const { base } = useMediaPalette();
  const clip = useLiveClip(baseClip);
  const clean = useFilteredText();
  const playerLabel = usePlayerName();
  const { cover, reveal } = useSensitive(baseClip.id, clip?.is_sensitive, mine);
  // Views are creator stats: only the author sees them (0042).
  const myViews = useMyClipViews(baseClip.id, mine && active);
  // Uploaded clips: tap to pause; scrolling to another clip and back starts it again.
  const [paused, setPaused] = useState(false);
  const [wasActive, setWasActive] = useState(active);
  if (wasActive !== active) {
    setWasActive(active);
    if (active) setPaused(false);
  }
  if (!clip) return <View style={{ height, backgroundColor: base }} />;

  const hidden = isHiddenPlayer(clip.author);
  const name = playerLabel(clip.author);
  const ago = agoLabel(clip.created_at, now, (time) => T('clips.ago', { time }));

  return (
    <View style={{ height, backgroundColor: base, overflow: 'hidden' }}>
      {cover === 'shown' ? (
        clip.platform === 'upload' ? (
          <ClipMedia
            clip={clip}
            game={game}
            playing={active && !paused}
            onTogglePause={() => setPaused((p) => !p)}
            onPlay={paused || !active ? () => setPaused(false) : undefined}
            playOffset={CAPTION_BLOCK}
          />
        ) : (
          <ClipMedia clip={clip} game={game} onPlay={() => actions.play(clip)} playOffset={CAPTION_BLOCK} />
        )
      ) : (
        // No thumbnail and no play button until the viewer asks to see it.
        <View style={styles.covered}>
          <SensitiveCover cover={cover} onReveal={reveal} onDark />
        </View>
      )}

      {/* Right rail */}
      <View style={styles.rail}>
        <RailButton
          glyph="GG"
          count={formatCount(clip.gg_count)}
          active={clip.my_gg}
          pop={clip.my_gg}
          reduced={reduced}
          onPress={() => actions.gg(clip)}
          accessibilityLabel={`${clip.gg_count} ${t.words.gg}`}
          accessibilityHint={clip.my_gg ? `Takes back your ${t.words.gg}` : `Gives this clip ${t.words.gg}`}
        />
        <RailButton
          icon="chatbubble-outline"
          count={formatCount(clip.comment_count)}
          onPress={() => actions.comments(clip)}
          accessibilityLabel={`${clip.comment_count} comments`}
          accessibilityHint="Opens the comments"
        />
        <RailButton icon="share-outline" label="Share" onPress={() => actions.share(clip)} accessibilityLabel="Share clip" />
        {mine ? (
          <RailButton icon="ellipsis-horizontal" onPress={() => actions.more(clip)} accessibilityLabel="More options" accessibilityHint="Delete your clip" testID="clip-more-options" />
        ) : (
          <RailButton
            icon="flag-outline"
            onPress={() => router.push({ pathname: '/report', params: { type: 'clip', id: clip.id } })}
            accessibilityLabel="Report clip"
          />
        )}
      </View>

      {/* Caption block */}
      <View style={styles.caption}>
        <View style={styles.authorRow}>
          <Pressable
            onPress={() => actions.openAuthor(clip)}
            disabled={hidden}
            accessibilityRole={hidden ? undefined : 'button'}
            accessibilityLabel={`${name}${hidden ? '' : `, @${clean(clip.author.username)}`}, posted ${timeAgo(clip.created_at, now)}`}
            accessibilityHint={hidden ? undefined : 'Opens their profile'}
            style={styles.author}
            hitSlop={4}
          >
            <Avatar uri={clip.author.avatar_url} name={name} size={36} backdrop={base} icon={hidden ? 'person' : undefined} />
            <View style={{ marginLeft: 10, flexShrink: 1 }}>
              <RNText style={[styles.name, { fontFamily: t.fonts.bodyBold }]} numberOfLines={1} maxFontSizeMultiplier={1.3}>
                {name}
              </RNText>
              <RNText style={[styles.sub, { fontFamily: t.fonts.body }]} numberOfLines={1} maxFontSizeMultiplier={1.3}>
                {hidden ? (game?.name ?? '') : `@${clean(clip.author.username)}${game ? ` · ${game.name}` : ''}`}
              </RNText>
            </View>
          </Pressable>

          {!mine && !hidden ? (
            <Pressable
              onPress={() => actions.squadUp(clip)}
              disabled={!!squadState}
              accessibilityRole="button"
              accessibilityLabel={squadState === 'sent' ? `Invite sent to ${name}` : `${t.words.squadUp} with ${name}`}
              accessibilityHint={squadState ? undefined : 'Invites them to your party'}
              accessibilityState={{ disabled: !!squadState, busy: squadState === 'sending' }}
              hitSlop={{ top: 6, bottom: 6, left: 4, right: 4 }}
              style={({ pressed }) => [styles.pill, pressed && { backgroundColor: 'rgba(255,255,255,0.14)' }]}
            >
              {squadState === 'sending' ? (
                <ActivityIndicator size="small" color={ON_MEDIA} />
              ) : (
                <RNText numberOfLines={1} maxFontSizeMultiplier={1.2} style={[styles.pillText, { fontFamily: t.fonts.bodyBold }]}>
                  {squadState === 'sent' ? T('clips.invited') : t.words.squadUp}
                </RNText>
              )}
            </Pressable>
          ) : null}
        </View>

        <RNText
          accessibilityRole="header"
          numberOfLines={2}
          maxFontSizeMultiplier={1.3}
          style={[styles.title, { fontFamily: t.fonts.bodyBold }]}
        >
          {cover === 'shown' ? clean(clip.title) : T('safety.sensitive.title')}
        </RNText>
        {cover === 'shown' && showCaption && clip.caption ? (
          <RNText style={[styles.body, { fontFamily: t.fonts.body }]} numberOfLines={3}>
            {clean(clip.caption)}
          </RNText>
        ) : null}

        <View style={styles.metaRow}>
          <RNText style={[styles.sub, { fontFamily: t.fonts.body }]} numberOfLines={1} maxFontSizeMultiplier={1.3}>
            {PLATFORM_LABELS[clip.platform]} · {ago}
            {myViews !== null ? ` · ${formatCount(myViews)} ${myViews === 1 ? 'view' : 'views'}` : ''}
          </RNText>
          {clip.tournament_id ? (
            <Pressable
              onPress={() => router.push({ pathname: '/tournaments/[id]', params: { id: clip.tournament_id as string } })}
              accessibilityRole="button"
              accessibilityLabel={T('clips.cupA11y')}
              hitSlop={{ top: 16, bottom: 16, left: 8, right: 8 }}
              style={styles.cup}
            >
              <Ionicons name="trophy-outline" size={13} color={ON_MEDIA_MUTED} />
              <RNText style={[styles.sub, { fontFamily: t.fonts.bodyMedium, marginLeft: 4 }]}>{T('clips.cup')}</RNText>
            </Pressable>
          ) : null}
        </View>
      </View>

      {progress !== undefined ? (
        <View style={styles.progressTrack} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <View style={{ width: `${progressPercent(progress)}%`, height: '100%', backgroundColor: t.colors.primary }} />
        </View>
      ) : null}
    </View>
  );
});

const styles = StyleSheet.create({
  covered: { position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, justifyContent: 'center', paddingLeft: 24, paddingRight: 80, paddingBottom: CAPTION_BLOCK },
  rail: { position: 'absolute', right: 12, bottom: 118, alignItems: 'center', gap: 18 },
  caption: { position: 'absolute', left: 16, right: 80, bottom: 20, gap: spacing.sm },
  authorRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  author: { flexDirection: 'row', alignItems: 'center', flexShrink: 1, minHeight: 44 },
  name: { color: ON_MEDIA, fontSize: 15, ...TEXT_SHADOW },
  sub: { color: ON_MEDIA_MUTED, fontSize: 12, ...TEXT_SHADOW },
  pill: {
    height: 32,
    minWidth: 56,
    paddingHorizontal: 12,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: 'rgba(242,239,232,0.5)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  pillText: { color: ON_MEDIA, fontSize: 13 },
  title: { color: ON_MEDIA, fontSize: 18, lineHeight: 24, ...TEXT_SHADOW },
  body: { color: ON_MEDIA_MUTED, fontSize: 14, lineHeight: 20, ...TEXT_SHADOW },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  cup: { flexDirection: 'row', alignItems: 'center' },
  progressTrack: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 2, backgroundColor: 'rgba(242,239,232,0.2)' },
});
