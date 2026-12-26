import { Ionicons } from '@expo/vector-icons';
import { memo } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Avatar, displayLineHeight, Text } from '../../components/ui';
import { COMMUNITY_KIND_LABELS, type CommunityPostKind, type CommunityPostSummary, type Game } from '../../lib/types';
import { useT } from '../../lib/i18n';
import { useFilteredText, usePlayerName, useSensitive } from '../../lib/safety';
import { useUserId } from '../../providers/AuthProvider';
import { SensitiveCover } from '../safety/SensitiveCover';
import { designTokens, fontSize, makeStyles, spacing, useTheme } from '../../theme';
import { useGgState, wasEdited } from './api';
import { compactCount, plural, timeAgo } from './format';
import { PostImageThumb } from './PostMedia';
import { KindTag, SolvedTag, SpoilerTag } from './Tags';

/**
 * One post in the Community feed: a row on the background divided by a hairline, no box.
 * The top line is "TYPE · GAME · time"; with `onFilterKind` / `onFilterGame` the type and the game
 * are buttons that filter the feed. `featured` (the top post on Hot) gets a bigger headline.
 */
export const PostRow = memo(function PostRow({
  item,
  game,
  onPress,
  now = Date.now(),
  featured,
  onFilterKind,
  onFilterGame,
  activeKind,
  activeGameId,
}: {
  item: CommunityPostSummary;
  game: Game | undefined;
  onPress: () => void;
  now?: number;
  featured?: boolean;
  onFilterKind?: (kind: CommunityPostKind) => void;
  onFilterGame?: (gameId: string) => void;
  activeKind?: CommunityPostKind | null;
  activeGameId?: string | null;
}) {
  const t = useTheme();
  const T = useT();
  const clean = useFilteredText();
  const playerLabel = usePlayerName();
  const s = useStyles();
  const d = designTokens(t);
  const { post, author, is_solved } = item;
  const myId = useUserId();
  const { cover, reveal } = useSensitive(post.id, post.is_sensitive, post.author_id === myId);
  const title = cover === 'shown' ? clean(post.title) : T('safety.sensitive.title');
  const gg = useGgState('post', post.id, { has_gg: item.has_gg, gg_count: post.gg_count });
  const name = playerLabel(author);
  const ago = timeAgo(post.created_at, now) + (wasEdited(post) ? ' · edited' : '');
  const preview = post.is_spoiler ? '' : clean(post.body.replace(/\s+/g, ' ').trim());
  // Images stay hidden in the feed on spoiler posts, as the text does.
  const images = post.is_spoiler ? [] : (post.images ?? []);

  const a11y = [
    `${COMMUNITY_KIND_LABELS[post.kind]}${is_solved ? ', solved' : ''}${post.is_spoiler ? ', contains spoilers' : ''}${game ? `, ${game.name}` : ''}${images.length ? `, ${plural(images.length, 'image', 'images')}` : ''}${post.tournament_id ? ', tournament invite' : ''}`,
    title,
    `By ${name}, ${ago}`,
    `${gg.gg_count} ${t.words.gg}, ${plural(post.reply_count, 'reply', 'replies')}`,
  ].join('. ');

  return (
    <Pressable
      onPress={() => {
        // Tapping a covered post is the "tap to view".
        if (cover === 'covered') reveal();
        onPress();
      }}
      accessibilityRole="button"
      accessibilityLabel={a11y}
      style={({ pressed }) => [s.row, pressed && { backgroundColor: d.surface.raised }]}
    >
      <View style={s.top}>
        <KindTag
          kind={post.kind}
          active={activeKind === post.kind}
          onPress={onFilterKind ? () => onFilterKind(post.kind) : undefined}
        />
        {is_solved ? <SolvedTag /> : null}
        {post.is_spoiler ? <SpoilerTag /> : null}
        {game ? (
          <>
            <Text style={s.sep}>·</Text>
            {onFilterGame ? (
              <Pressable
                onPress={() => onFilterGame(game.id)}
                hitSlop={{ top: 12, bottom: 12, left: 6, right: 6 }}
                accessibilityRole="button"
                accessibilityLabel={activeGameId === game.id ? `Showing ${game.name} only` : `Show only ${game.name} posts`}
                style={s.gameWrap}
              >
                <Text style={[s.game, activeGameId === game.id && s.gameActive]} numberOfLines={1}>
                  {game.name}
                </Text>
              </Pressable>
            ) : (
              <Text style={s.game} numberOfLines={1}>
                {game.name}
              </Text>
            )}
          </>
        ) : null}
        <Text variant="caption" style={s.time} numberOfLines={1}>
          {ago}
        </Text>
      </View>

      {cover === 'shown' ? (
        <>
          <Text style={featured ? s.featuredTitle : s.title} numberOfLines={featured ? 3 : 2}>
            {title}
          </Text>
          {preview ? (
            <Text style={s.preview} numberOfLines={featured ? 3 : 2}>
              {preview}
            </Text>
          ) : post.is_spoiler ? (
            <Text variant="caption" muted numberOfLines={1} style={s.spoilerNote}>
              Spoilers hidden. Open to read.
            </Text>
          ) : null}
          <PostImageThumb images={images} />
        </>
      ) : (
        <SensitiveCover cover={cover} style={s.cover} />
      )}

      <View style={s.meta}>
        <View style={s.author}>
          <Avatar uri={author.avatar_url} name={name} size={22} />
          <Text variant="label" numberOfLines={1} style={s.authorName}>
            {name}
          </Text>
        </View>
        <View style={s.stat}>
          <Ionicons name={gg.has_gg ? 'ribbon' : 'ribbon-outline'} size={14} color={gg.has_gg ? d.primaryText : t.colors.textMuted} />
          <Text variant="label" style={gg.has_gg ? { color: d.primaryText } : undefined}>
            {compactCount(gg.gg_count)} {t.words.gg}
          </Text>
        </View>
        {post.tournament_id ? (
          <View style={s.stat}>
            <Ionicons name="trophy-outline" size={14} color={d.primaryText} />
            <Text variant="label" style={{ color: d.primaryText }}>
              Join
            </Text>
          </View>
        ) : null}
        <View style={s.stat}>
          <Ionicons name="chatbubble-outline" size={14} color={t.colors.textMuted} />
          <Text variant="label">{compactCount(post.reply_count)}</Text>
        </View>
      </View>
      <View style={[s.divider, { backgroundColor: d.hairline }]} />
    </Pressable>
  );
});

const useStyles = makeStyles((t) =>
  StyleSheet.create({
    row: {
      paddingVertical: spacing.lg,
      paddingHorizontal: spacing.lg,
      minHeight: 44,
    },
    featuredTitle: {
      fontFamily: t.fonts.display,
      fontSize: fontSize.title,
      lineHeight: displayLineHeight(t, fontSize.title) + 2,
      color: t.colors.text,
      letterSpacing: t.shape.headingUppercase ? Math.min(1, t.shape.headingLetterSpacing) : t.shape.headingLetterSpacing,
      textTransform: t.shape.headingUppercase ? 'uppercase' : 'none',
      marginTop: spacing.sm,
    },
    divider: { position: 'absolute', left: spacing.lg, right: 0, bottom: 0, height: StyleSheet.hairlineWidth },
    top: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs + 2 },
    sep: { color: t.colors.textFaint, fontSize: fontSize.xs },
    gameWrap: { flexShrink: 1 },
    game: {
      flexShrink: 1,
      fontFamily: t.fonts.heading,
      fontSize: fontSize.xs,
      lineHeight: fontSize.xs + 4,
      color: t.colors.textMuted,
      letterSpacing: Math.max(0.4, t.shape.headingLetterSpacing),
      textTransform: 'uppercase',
    },
    gameActive: { color: t.colors.text, textDecorationLine: 'underline' },
    time: { marginLeft: 'auto', paddingLeft: spacing.sm },
    title: {
      fontFamily: t.fonts.heading,
      fontSize: fontSize.xl - 2,
      lineHeight: Math.round((fontSize.xl - 2) * (t.shape.headingUppercase ? 1.15 : 1.35)),
      color: t.colors.text,
      letterSpacing: t.shape.headingLetterSpacing,
      textTransform: t.shape.headingUppercase ? 'uppercase' : 'none',
      marginTop: spacing.sm,
    },
    preview: {
      fontFamily: t.fonts.body,
      fontSize: fontSize.sm,
      lineHeight: 20,
      color: t.colors.textMuted,
      marginTop: spacing.xs,
    },
    spoilerNote: { marginTop: spacing.xs },
    cover: { marginTop: spacing.sm },
    meta: { flexDirection: 'row', alignItems: 'center', gap: spacing.lg, marginTop: spacing.md },
    author: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, flexShrink: 1, marginRight: 'auto' },
    authorName: { flexShrink: 1 },
    stat: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  }),
);
