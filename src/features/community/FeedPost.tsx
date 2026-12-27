// One post in the Community feed: a card with its top edge lit in the game's colour, laid out like
// an Instagram home-feed post:
//   avatar · name · game · time                     QUESTION / EVENT
//   [ full-width photos, swipe, double tap = GG ]     (or a big title for text posts)
//   [ tournament strip: name · when · teams  Join ]
//   GG  reply  share                                  Answer (questions)
//   14 GGs
//   name  Title — body…
//   View all 6 replies
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { memo, useState } from 'react';
import { Pressable, Share, StyleSheet, useWindowDimensions, View } from 'react-native';
import { Alert } from '../../lib/dialog';
import { Avatar, Button, displayLineHeight, GradientFill, Text } from '../../components/ui';
import { useT } from '../../lib/i18n';
import { useFilteredText, usePlayerName, useSensitive } from '../../lib/safety';
import { COMMUNITY_KIND_LABELS, type CommunityPostKind, type CommunityPostSummary, type Game } from '../../lib/types';
import { useUserId } from '../../providers/AuthProvider';
import { designTokens, fontSize, makeStyles, spacing, useTheme } from '../../theme';
import { SensitiveCover } from '../safety/SensitiveCover';
import { formatScrimTime, startsIn } from '../scrims/logic';
import { PHASE_LABELS, slotsLabel, tournamentPhase } from '../tournaments/logic';
import { toggleGg, useGgState, wasEdited } from './api';
import { compactCount, plural, timeAgo } from './format';
import { PostCarousel } from './PostCarousel';
import { useTournamentInfo } from './PostMedia';
import { communityErrorMessage, isOwnGgError } from './shared';
import { GgBurst } from '../arcade/GgBurst';
import { bump } from '../arcade/haptics';
import { gameAccent, gameInk } from '../space/accents';
import { NewsMark, NewsSourceRow } from './News';
import { KindTag, SolvedTag, SpoilerTag } from './Tags';

/** Space on both sides of a feed card. */
const CARD_MARGIN = 12;

export const FeedPost = memo(function FeedPost({
  item,
  game,
  now,
  onFilterKind,
  onFilterGame,
  activeKind,
  activeGameId,
}: {
  item: CommunityPostSummary;
  game: Game | undefined;
  /** The current time (the screen's minute clock), for "25m ago". */
  now: number;
  onFilterKind?: (kind: CommunityPostKind) => void;
  onFilterGame?: (gameId: string) => void;
  activeKind?: CommunityPostKind | null;
  activeGameId?: string | null;
}) {
  const t = useTheme();
  const T = useT();
  const s = useStyles();
  const d = designTokens(t);
  const { width: screen } = useWindowDimensions();
  // Photos fill the card, inside its margins and outline.
  const width = screen - 2 * CARD_MARGIN - 2;
  const [burst, setBurst] = useState(0);
  const clean = useFilteredText();
  const playerLabel = usePlayerName();
  const myId = useUserId();
  const { post, author, is_solved } = item;
  const own = post.author_id === myId;
  const { cover, reveal } = useSensitive(post.id, post.is_sensitive, own);
  const gg = useGgState('post', post.id, { has_gg: item.has_gg, gg_count: post.gg_count });
  const name = playerLabel(author);
  const ago = timeAgo(post.created_at, now) + (wasEdited(post) ? ' · edited' : '');
  const shown = cover === 'shown';
  const title = shown ? clean(post.title) : T('safety.sensitive.title');
  const body = post.is_spoiler ? '' : clean(post.body.replace(/\s+/g, ' ').trim());
  // Spoiler and covered posts keep their photos hidden in the feed, like their text.
  const images = shown && !post.is_spoiler ? (post.images ?? []) : [];
  const isQuestion = post.kind === 'question';
  const isNews = post.kind === 'news';

  const open = () => {
    if (cover === 'covered') reveal();
    router.push({ pathname: '/community/[id]', params: { id: post.id } });
  };
  const openAuthor = () => router.push({ pathname: '/user/[id]', params: { id: post.author_id } });

  const giveGg = async (onlyGive = false) => {
    if (own || (onlyGive && gg.has_gg)) return;
    if (!gg.has_gg) {
      bump(true);
      setBurst((n) => n + 1);
    }
    try {
      await toggleGg('post', post.id, { has_gg: gg.has_gg, gg_count: gg.gg_count });
    } catch (e) {
      Alert.alert(`Couldn't update ${t.words.gg}`, isOwnGgError(e) ? `You can't give ${t.words.gg} to your own post.` : communityErrorMessage(e));
    }
  };

  const share = () => {
    const link = isNews && post.link_url ? `\n${post.link_url}` : '';
    void Share.share({ message: `${title}${link}\n\nOn Vinq: vinq://community/${post.id}` }).catch(() => undefined);
  };

  return (
    <View style={s.post}>
      {/* The card's top edge is lit in the game's colour. */}
      <View style={s.edge}>
        <GradientFill from={gameAccent(post.game_id) ?? t.colors.primary} to={t.look.second} toOpacity={0} direction="horizontal" />
      </View>
      {/* Header: who, which game, when; the post type on the right. */}
      <View style={s.header}>
        <Pressable onPress={openAuthor} accessibilityRole="button" accessibilityLabel={`${name}. Open profile`} hitSlop={4}>
          {isNews ? <NewsMark gameId={post.game_id} /> : <Avatar uri={author.avatar_url} name={name} size={36} />}
        </Pressable>
        <View style={s.who}>
          <Text style={s.name} numberOfLines={1} onPress={openAuthor}>
            {name}
          </Text>
          <View style={s.meta}>
            {game ? (
              <Pressable
                onPress={onFilterGame ? () => onFilterGame(game.id) : undefined}
                disabled={!onFilterGame}
                hitSlop={{ top: 10, bottom: 10, left: 4, right: 4 }}
                accessibilityRole="button"
                accessibilityLabel={activeGameId === game.id ? `Showing ${game.name} only` : `Show only ${game.name} posts`}
                style={{ flexShrink: 1 }}
              >
                <View style={s.gameTag}>
                  <View style={[s.gameDot, { backgroundColor: gameInk(t, game.id, t.colors.textMuted) }]} />
                  <Text
                    variant="caption"
                    numberOfLines={1}
                    style={[s.gameName, { color: gameInk(t, game.id, t.colors.textMuted) }, activeGameId === game.id && s.metaActive]}
                  >
                    {game.name}
                  </Text>
                </View>
              </Pressable>
            ) : null}
            <Text variant="caption" numberOfLines={1}>
              {game ? `\u00a0·\u00a0${ago}` : ago}
            </Text>
          </View>
        </View>
        <View style={s.tags}>
          {is_solved ? <SolvedTag /> : null}
          {post.is_spoiler ? <SpoilerTag /> : null}
          {post.kind !== 'take' || activeKind === 'take' ? (
            <KindTag kind={post.kind} active={activeKind === post.kind} onPress={onFilterKind && !isNews ? () => onFilterKind(post.kind) : undefined} />
          ) : null}
        </View>
      </View>

      {/* Photos, full width; or, for a text post, the title large. */}
      {!shown ? (
        <Pressable onPress={open} style={s.pad} accessibilityRole="button" accessibilityLabel={`${title}. Open post`}>
          <SensitiveCover cover={cover} />
        </Pressable>
      ) : images.length > 0 ? (
        <View style={s.media}>
          <PostCarousel images={images} width={width} label={title} onPress={open} onDoubleTap={own ? undefined : () => void giveGg(true)} />
        </View>
      ) : (
        <Pressable onPress={open} style={s.textPost} accessibilityRole="button" accessibilityLabel={`${COMMUNITY_KIND_LABELS[post.kind]}: ${title}. Open post`}>
          {/* Balanced: no single word left alone on the last line (Android). */}
          <Text textBreakStrategy="balanced" style={isQuestion ? s.questionTitle : s.bigTitle}>{title}</Text>
          {body ? (
            <Text style={s.body} numberOfLines={4}>
              {body}
            </Text>
          ) : post.is_spoiler ? (
            <Text variant="caption">Spoilers hidden. Tap to read.</Text>
          ) : null}
        </Pressable>
      )}

      {shown && isNews && post.link_url ? (
        <View style={s.pad}>
          <NewsSourceRow url={post.link_url} source={post.source_name} />
        </View>
      ) : null}

      {shown && post.tournament_id ? <TournamentStrip id={post.tournament_id} hasPhotos={images.length > 0} /> : null}

      {/* Actions */}
      <View style={[s.actions, images.length > 1 && s.actionsWithDots]}>
        <Pressable
          onPress={() => void giveGg()}
          disabled={own}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel={`${gg.gg_count} ${t.words.gg}`}
          accessibilityHint={own ? `You can't give ${t.words.gg} to your own post` : gg.has_gg ? `Takes back your ${t.words.gg}` : `Gives this post ${t.words.gg}`}
          accessibilityState={{ selected: gg.has_gg, disabled: own }}
          style={s.action}
        >
          <GgBurst fire={burst} />
          <Ionicons name={gg.has_gg ? 'ribbon' : 'ribbon-outline'} size={25} color={gg.has_gg ? t.colors.primary : own ? t.colors.textFaint : t.colors.text} />
        </Pressable>
        <Pressable onPress={open} hitSlop={8} accessibilityRole="button" accessibilityLabel={`${plural(post.reply_count, 'reply', 'replies')}. Reply`} style={s.action}>
          <Ionicons name="chatbubble-outline" size={24} color={t.colors.text} />
        </Pressable>
        <Pressable onPress={share} hitSlop={8} accessibilityRole="button" accessibilityLabel="Share post" style={s.action}>
          <Ionicons name="arrow-redo-outline" size={25} color={t.colors.text} />
        </Pressable>
        <View style={{ flex: 1 }} />
        {isQuestion && !is_solved ? (
          <Pressable onPress={open} hitSlop={8} accessibilityRole="button" accessibilityLabel="Answer this question" style={s.answer}>
            <Text variant="label" style={{ color: d.primaryText, fontFamily: t.fonts.bodyBold }}>
              Answer
            </Text>
          </Pressable>
        ) : null}
      </View>

      {/* Counts and caption */}
      <View style={s.pad}>
        {gg.gg_count > 0 ? (
          <Text style={s.count}>
            {compactCount(gg.gg_count)} {t.words.gg}
          </Text>
        ) : null}
        {shown && images.length > 0 ? (
          <Pressable onPress={open} accessibilityRole="button" accessibilityLabel={`${title}. Open post`}>
            <Text style={s.caption} numberOfLines={3}>
              <Text style={s.captionName}>{name} </Text>
              <Text style={s.captionTitle}>{title}</Text>
              {body ? <Text style={s.captionBody}>{` ${body}`}</Text> : null}
            </Text>
          </Pressable>
        ) : null}
        <Pressable onPress={open} hitSlop={6} accessibilityRole="button" style={s.repliesLink}>
          <Text variant="caption">
            {post.reply_count > 0
              ? post.reply_count === 1
                ? isQuestion
                  ? 'View 1 answer'
                  : 'View 1 reply'
                : `View all ${post.reply_count} ${isQuestion ? 'answers' : 'replies'}`
              : isQuestion
                ? 'No answers yet. Be the first.'
                : 'Add a reply'}
          </Text>
        </Pressable>
      </View>
    </View>
  );
});

/** A tournament linked to the post: name, when, how full, and a way in. */
function TournamentStrip({ id, hasPhotos }: { id: string; hasPhotos: boolean }) {
  const t = useTheme();
  const s = useStyles();
  const d = designTokens(t);
  const info = useTournamentInfo(id);
  const tour = info?.tour;
  if (!info) return <View style={[s.strip, hasPhotos && s.stripUnder]} />;
  if (!tour) return null;
  const phase = tournamentPhase(tour);
  const open = phase === 'registration';
  const when = phase === 'registration' || phase === 'closed' ? `Starts ${startsIn(tour.starts_at)}` : formatScrimTime(tour.starts_at);
  const go = () => router.push({ pathname: '/tournaments/[id]', params: { id: tour.id } });
  return (
    <Pressable
      onPress={go}
      accessibilityRole="button"
      accessibilityLabel={`Tournament ${tour.name}. ${PHASE_LABELS[phase]}. ${when}. ${slotsLabel(info.teams, tour.max_teams)}. Open`}
      style={({ pressed }) => [s.strip, hasPhotos && s.stripUnder, pressed && { opacity: 0.8 }]}
    >
      <Ionicons name="trophy" size={20} color={d.primaryText} />
      <View style={{ flex: 1 }}>
        <Text style={s.stripTitle} numberOfLines={1}>
          {tour.name}
        </Text>
        <Text variant="caption" numberOfLines={1}>
          {[when, slotsLabel(info.teams, tour.max_teams), tour.prize].filter(Boolean).join(' · ')}
        </Text>
      </View>
      <Button title={open ? 'Join' : 'View'} size="sm" variant={open ? 'primary' : 'secondary'} onPress={go} />
    </Pressable>
  );
}

const useStyles = makeStyles((t) => {
  const d = designTokens(t);
  return StyleSheet.create({
    post: {
      marginHorizontal: CARD_MARGIN,
      marginBottom: spacing.md,
      paddingTop: spacing.lg,
      paddingBottom: spacing.md,
      borderRadius: d.radius.card,
      borderWidth: 1,
      borderColor: d.edge,
      backgroundColor: d.surface.raised,
      overflow: 'hidden',
    },
    edge: { position: 'absolute', top: 0, left: 0, right: 0, height: 3 },
    pad: { paddingHorizontal: spacing.lg },
    header: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingHorizontal: spacing.lg, paddingBottom: spacing.md },
    who: { flex: 1, minWidth: 0 },
    name: { fontFamily: t.fonts.bodyBold, fontSize: fontSize.md, color: t.colors.text },
    meta: { flexDirection: 'row', alignItems: 'center' },
    metaActive: { textDecorationLine: 'underline' },
    gameTag: { flexDirection: 'row', alignItems: 'center', gap: 5, flexShrink: 1 },
    gameDot: { width: 6, height: 6, borderRadius: 1, transform: [{ rotate: '45deg' }] },
    gameName: { fontFamily: t.fonts.bodyBold, flexShrink: 1 },
    tags: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    media: {},
    textPost: { paddingHorizontal: spacing.lg, gap: spacing.sm },
    bigTitle: { fontFamily: t.fonts.heading, fontSize: fontSize.xl, lineHeight: displayLineHeight(t, fontSize.xl), color: t.colors.text },
    questionTitle: { fontFamily: t.fonts.heading, fontSize: fontSize.xl, lineHeight: displayLineHeight(t, fontSize.xl), color: t.colors.text },
    body: { fontFamily: t.fonts.body, fontSize: fontSize.md, lineHeight: 22, color: t.colors.textMuted },
    strip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      minHeight: 56,
      marginHorizontal: spacing.lg,
      marginTop: spacing.md,
      paddingVertical: spacing.sm,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderColor: d.hairline,
    },
    stripUnder: { marginTop: spacing.xl },
    stripTitle: { fontFamily: t.fonts.bodyBold, fontSize: fontSize.md, color: t.colors.text },
    actions: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: spacing.md, paddingTop: spacing.sm },
    actionsWithDots: { paddingTop: spacing.lg },
    action: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
    answer: { minHeight: 44, justifyContent: 'center', paddingHorizontal: spacing.sm },
    count: { fontFamily: t.fonts.bodyBold, fontSize: fontSize.sm, color: t.colors.text, marginBottom: 2 },
    caption: { fontSize: fontSize.sm, lineHeight: 20, color: t.colors.text },
    captionName: { fontFamily: t.fonts.bodyBold, color: t.colors.text },
    captionTitle: { fontFamily: t.fonts.bodyMedium, color: t.colors.text },
    captionBody: { fontFamily: t.fonts.body, color: t.colors.textMuted },
    repliesLink: { marginTop: spacing.xs, minHeight: 24, justifyContent: 'center' },
  });
});
