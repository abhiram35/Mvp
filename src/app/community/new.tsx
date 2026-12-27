import { Ionicons } from '@expo/vector-icons';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { Image } from 'expo-image';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Alert } from '../../lib/dialog';
import { Button, EmptyState, ErrorState, LoadingState, Screen, Text, TextField, type IconName } from '../../components/ui';
import { communityErrorMessage, createPost, updatePost, useCommunityPost } from '../../features/community/api';
import { COMMUNITY_LIMITS, spoilerForGame } from '../../features/community/format';
import { isEventsOffError } from '../../lib/serverErrors';
import { MAX_POST_IMAGES, pickPostImages, removePostImages, uploadPostImages, type LocalImage } from '../../features/community/media';
import { TournamentInviteCard, useTournamentInfo } from '../../features/community/PostMedia';
import { fetchTournaments } from '../../features/tournaments/api';
import { tournamentPhase } from '../../features/tournaments/logic';
import type { Tournament } from '../../features/tournaments/types';
import { useGames } from '../../features/games/useGames';
import { Checkbox } from '../../features/profile/Checkbox';
import { HorizontalChips } from '../../features/lfg/HorizontalChips';
import { BannedBanner } from '../../features/moderation/BannedBanner';
import { useMyStatus } from '../../features/moderation/useMyStatus';
import { SwitchRow } from '../../features/notifications/PrefsParts';
import { useT } from '../../lib/i18n';
import type { CommunityPostKind } from '../../lib/types';
import { useUserId } from '../../providers/AuthProvider';
import { designTokens, fontSize, makeStyles, spacing, useTheme } from '../../theme';
import { confirmKindness } from '../../lib/kindnessPrompt';

const KIND_OPTIONS: { kind: CommunityPostKind; title: string; hint: string; icon: IconName }[] = [
  { kind: 'take', title: 'Share a take', hint: 'Opinions, reviews, tier lists, patch rants', icon: 'megaphone-outline' },
  { kind: 'question', title: 'Ask a question', hint: 'Get help from players: lag, settings, ranked tips', icon: 'help-circle-outline' },
  { kind: 'event', title: 'Post an event', hint: 'Tournaments, scrims, LAN meetups, watch parties', icon: 'calendar-outline' },
];

const PLACEHOLDERS: Record<CommunityPostKind, { title: string; body: string }> = {
  take: {
    title: 'e.g. The new patch made snipers way too strong',
    body: 'Say what you think and why. Keep it about the game, not the players.',
  },
  question: {
    title: 'e.g. Ping jumps to 200+ every evening on BGMI',
    body: 'Include your device or PC specs, the game mode, and what you already tried. The more detail, the faster someone can help.',
  },
  event: {
    title: 'e.g. 5v5 Valorant cup this Saturday, 8 teams',
    body: 'When it is, who can join, the format and how to sign up. Add a poster below if you have one.',
  },
};

/** Asks whether to post an event as a take while Event posts are switched off on the server. */
function askPostAsTake(): Promise<boolean> {
  return new Promise((resolve) => {
    Alert.alert(
      "Event posts aren't on yet",
      'Post it as a take for now? The tournament and images stay on the post.',
      [
        { text: 'Cancel', style: 'cancel', onPress: () => resolve(false) },
        { text: 'Post as a take', onPress: () => resolve(true) },
      ],
      { cancelable: true, onDismiss: () => resolve(false) },
    );
  });
}

function isKind(v: string | undefined): v is CommunityPostKind {
  return v === 'take' || v === 'question' || v === 'event';
}

/** Open tournaments to link from an event post: registration still open, soonest first. */
function useOpenTournaments(enabled: boolean): Tournament[] {
  const [list, setList] = useState<Tournament[]>([]);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    fetchTournaments(null)
      .then((all) => live && setList(all.filter((x) => tournamentPhase(x) === 'registration').slice(0, 12)))
      .catch(() => live && setList([]));
    return () => {
      live = false;
    };
  }, [enabled]);
  return enabled ? list : [];
}

function single(v: string | string[] | undefined): string | undefined {
  return Array.isArray(v) ? v[0] : v;
}

export default function NewCommunityPostScreen() {
  const params = useLocalSearchParams<{ edit?: string; kind?: string; tournament?: string }>();
  const editId = single(params.edit);
  const presetKind = single(params.kind);
  const presetTournament = single(params.tournament);
  const editing = !!editId;
  const t = useTheme();
  const s = useStyles();
  const T = useT();
  const myId = useUserId();
  const { games, loading: gamesLoading, error: gamesError } = useGames();
  const existing = useCommunityPost(editId);

  const [kind, setKind] = useState<CommunityPostKind | null>(
    presetTournament && !editId ? 'event' : isKind(presetKind) ? presetKind : null,
  );
  const [tournamentId, setTournamentId] = useState<string | null>(editId ? null : (presetTournament ?? null));
  const [images, setImages] = useState<LocalImage[]>([]);
  const [picking, setPicking] = useState(false);
  /** The linked tournament filled the title and game once. */
  const [tourPrefilled, setTourPrefilled] = useState(false);
  const [gameId, setGameId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [spoiler, setSpoiler] = useState(false);
  const [sensitive, setSensitive] = useState(false);
  /** The author flipped the spoiler box themselves: stop auto-setting it from the game. */
  const [spoilerTouched, setSpoilerTouched] = useState(false);
  const [touched, setTouched] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [prefilled, setPrefilled] = useState(false);
  const { banned } = useMyStatus();
  // Paused players can still edit their own posts, but not create new ones.
  const blockedByBan = banned && !editing;
  const tournament = useTournamentInfo(tournamentId);
  const openTournaments = useOpenTournaments(!editing && kind === 'event' && !tournamentId);

  // A linked tournament fills an empty title and the game once it has loaded.
  if (!editing && tournament?.tour && !tourPrefilled) {
    const tour = tournament.tour;
    if (!title.trim()) setTitle(`Join ${tour.name}`.slice(0, COMMUNITY_LIMITS.titleMax));
    if (!gameId) setGameId(tour.game_id);
    setTourPrefilled(true);
  }

  // Editing: fill the form once the post has loaded (state adjusted during render, not in an effect).
  if (editing && !prefilled && existing.summary) {
    const p = existing.summary.post;
    setKind(p.kind);
    setGameId(p.game_id);
    setTitle(p.title);
    setBody(p.body);
    setSpoiler(p.is_spoiler);
    setSensitive(p.is_sensitive === true);
    setPrefilled(true);
  }

  const trimmedTitle = title.trim();
  const trimmedBody = body.trim();
  const kindError = touched && !kind ? 'Choose what you are posting' : null;
  const titleError =
    touched && trimmedTitle.length < COMMUNITY_LIMITS.titleMin
      ? `Title needs at least ${COMMUNITY_LIMITS.titleMin} characters`
      : trimmedTitle.length > COMMUNITY_LIMITS.titleMax
        ? `Keep the title under ${COMMUNITY_LIMITS.titleMax} characters`
        : null;
  const bodyError =
    touched && trimmedBody.length < COMMUNITY_LIMITS.bodyMin
      ? kind === 'question'
        ? 'Describe the problem'
        : kind === 'event'
          ? 'Say when and how to join'
          : 'Write something'
      : trimmedBody.length > COMMUNITY_LIMITS.bodyMax
        ? `Keep it under ${COMMUNITY_LIMITS.bodyMax} characters`
        : null;

  const valid =
    !!kind &&
    trimmedTitle.length >= COMMUNITY_LIMITS.titleMin &&
    trimmedTitle.length <= COMMUNITY_LIMITS.titleMax &&
    trimmedBody.length >= COMMUNITY_LIMITS.bodyMin &&
    trimmedBody.length <= COMMUNITY_LIMITS.bodyMax;

  const submit = async () => {
    setTouched(true);
    if (!valid || !kind || submitting) return;
    if (!(await confirmKindness(trimmedTitle, trimmedBody))) return;
    setSubmitting(true);
    try {
      if (editing && editId) {
        await updatePost(editId, { title: trimmedTitle, body: trimmedBody, game_id: gameId, is_spoiler: spoiler, ...(sensitive !== (existing.summary?.post.is_sensitive === true) ? { is_sensitive: sensitive } : {}) });
        if (router.canGoBack()) router.back();
        else router.replace({ pathname: '/community/[id]', params: { id: editId } });
      } else {
        const paths = images.length > 0 && myId ? await uploadPostImages(myId, images) : [];
        const create = (k: CommunityPostKind) =>
          createPost({
            kind: k,
            game_id: gameId,
            title: trimmedTitle,
            body: trimmedBody,
            is_spoiler: spoiler,
            is_sensitive: sensitive,
            images: paths,
            tournament_id: kind === 'event' ? tournamentId : null,
          });
        let id: string;
        try {
          id = await create(kind);
        } catch (e) {
          // Until the server takes Event posts, offer to post it as a take (tournament and images kept).
          if (kind === 'event' && isEventsOffError(e) && (await askPostAsTake())) {
            try {
              id = await create('take');
            } catch (e2) {
              void removePostImages(paths);
              throw e2;
            }
          } else {
            void removePostImages(paths);
            if (kind === 'event' && isEventsOffError(e)) {
              setSubmitting(false);
              return;
            }
            throw e;
          }
        }
        router.replace({ pathname: '/community/[id]', params: { id } });
      }
    } catch (e) {
      Alert.alert(editing ? "Couldn't save changes" : "Couldn't post", communityErrorMessage(e));
      setSubmitting(false);
    }
  };

  const addImages = async () => {
    if (picking) return;
    setPicking(true);
    try {
      const picked = await pickPostImages(MAX_POST_IMAGES - images.length);
      if (picked === null) Alert.alert('Permission needed', 'Allow photo access in Settings to add images.');
      else if (picked.length > 0) setImages((cur) => [...cur, ...picked].slice(0, MAX_POST_IMAGES));
    } catch {
      Alert.alert("Couldn't open photos", 'Please try again.');
    } finally {
      setPicking(false);
    }
  };

  const screenTitle = editing
    ? 'Edit post'
    : kind
      ? (KIND_OPTIONS.find((o) => o.kind === kind)?.title ?? 'New post')
      : 'New post';
  const header = <Stack.Screen options={{ title: screenTitle }} />;

  if (gamesLoading || (editing && existing.loading && !existing.summary)) {
    return (
      <Screen edges={['bottom']}>
        {header}
        <LoadingState />
      </Screen>
    );
  }
  if (editing && existing.error && !existing.summary) {
    return (
      <Screen edges={['bottom']}>
        {header}
        <ErrorState message={existing.error} onRetry={() => void existing.reload()} />
      </Screen>
    );
  }
  if (editing && (!existing.summary || existing.summary.post.author_id !== myId)) {
    return (
      <Screen edges={['bottom']}>
        {header}
        <EmptyState
          icon="lock-closed-outline"
          title="You can't edit this post"
          message="It may have been deleted, or it isn't yours."
          action={<Button title="Go back" variant="secondary" onPress={() => router.back()} />}
        />
      </Screen>
    );
  }

  const placeholders = PLACEHOLDERS[kind ?? 'take'];
  const submitLabel = editing ? 'Save changes' : kind === 'question' ? 'Ask question' : kind === 'event' ? 'Post event' : 'Post take';

  return (
    <>
      <Screen scroll edges={['bottom']}>
        {header}
        {blockedByBan ? <BannedBanner force /> : null}
        <View style={{ height: spacing.lg }} />

        {editing ? null : (
          <View style={s.section}>
            <Text variant="label" style={s.sectionLabel}>
              What are you posting?
            </Text>
            <View style={s.kinds} accessibilityRole="radiogroup">
              {KIND_OPTIONS.map((o) => {
                const selected = kind === o.kind;
                return (
                  <Pressable
                    key={o.kind}
                    onPress={() => setKind(o.kind)}
                    accessibilityRole="radio"
                    accessibilityLabel={`${o.title}. ${o.hint}`}
                    accessibilityState={{ selected, checked: selected }}
                    style={({ pressed }) => [
                      s.kind,
                      selected && s.kindSelected,
                      pressed && { opacity: 0.7 },
                    ]}
                  >
                    <Ionicons name={o.icon} size={24} color={selected ? t.colors.primary : t.colors.textMuted} />
                    <View style={{ flex: 1 }}>
                      <Text variant="heading" style={s.kindTitle}>
                        {o.title}
                      </Text>
                      <Text variant="caption" style={s.kindHint}>
                        {o.hint}
                      </Text>
                    </View>
                    <Ionicons
                      name={selected ? 'radio-button-on' : 'radio-button-off'}
                      size={20}
                      color={selected ? t.colors.primary : t.colors.textMuted}
                    />
                  </Pressable>
                );
              })}
            </View>
            {kindError ? (
              <Text variant="caption" style={s.error}>
                {kindError}
              </Text>
            ) : null}
          </View>
        )}

        {editing ? null : (
          <View style={s.section}>
            <Text variant="label" style={s.sectionLabel}>
              {`Photos (optional) · ${images.length}/${MAX_POST_IMAGES}`}
            </Text>
            <View style={s.images}>
              {images.map((img, i) => (
                <View key={img.uri} style={s.imageTile}>
                  <Image source={{ uri: img.uri }} style={StyleSheet.absoluteFill} contentFit="cover" />
                  <Pressable
                    onPress={() => setImages((cur) => cur.filter((_, j) => j !== i))}
                    accessibilityRole="button"
                    accessibilityLabel={`Remove image ${i + 1}`}
                    hitSlop={8}
                    style={s.imageRemove}
                  >
                    <Ionicons name="close" size={14} color="#fff" />
                  </Pressable>
                </View>
              ))}
              {images.length < MAX_POST_IMAGES ? (
                <Pressable
                  onPress={() => void addImages()}
                  accessibilityRole="button"
                  accessibilityLabel="Add images"
                  disabled={picking}
                  style={({ pressed }) => [s.imageTile, s.imageAdd, pressed && { backgroundColor: t.colors.surfaceRaised }]}
                >
                  <Ionicons name="image-outline" size={22} color={t.colors.textMuted} />
                  <Text variant="caption">{picking ? 'Opening…' : 'Add'}</Text>
                </Pressable>
              ) : null}
            </View>
            <Text variant="caption" style={s.sectionHint}>
              Posters, screenshots, brackets. Up to 4; they can&apos;t be changed after posting.
            </Text>
          </View>
        )}

        {!editing && kind === 'event' ? (
          <View style={s.section}>
            <Text variant="label" style={s.sectionLabel}>
              Tournament (optional)
            </Text>
            {tournamentId ? (
              <TournamentInviteCard info={tournament} onRemove={() => setTournamentId(null)} />
            ) : openTournaments.length > 0 ? (
              <>
                <Text variant="caption" style={s.sectionHint}>
                  Link one so players can see the details and join from your post.
                </Text>
                <HorizontalChips
                  options={openTournaments.map((x) => ({ value: x.id, label: `🏆 ${x.name}` }))}
                  value={null}
                  onChange={(id) => {
                    if (!id) return;
                    setTournamentId(id);
                    setTourPrefilled(false);
                  }}
                />
              </>
            ) : (
              <Text variant="caption">
                No tournaments are open for sign-ups right now. Create one from Play, then post it here.
              </Text>
            )}
          </View>
        ) : null}

        <View style={s.section}>
          <Text variant="label" style={s.sectionLabel}>
            Game (optional)
          </Text>
          {gamesError ? (
            <Text variant="caption">Couldn&apos;t load games. Your post will go under General.</Text>
          ) : (
            <HorizontalChips
              options={games.map((g) => ({ value: g.id, label: `${g.emoji} ${g.name}` }))}
              value={gameId}
              onChange={(id) => {
                setGameId(id);
                // Story posts are spoiler-tagged by default, and un-tagged again when the game changes
                // away from a story game, unless the author set the box themselves.
                setSpoiler((cur) =>
                  spoilerForGame(cur, games.find((x) => x.id === id), { editing, touched: spoilerTouched }),
                );
              }}
              allLabel="General"
            />
          )}
        </View>

        <TextField
          label="Title"
          placeholder={placeholders.title}
          value={title}
          onChangeText={setTitle}
          maxLength={COMMUNITY_LIMITS.titleMax}
          error={titleError}
          hint={`${title.length}/${COMMUNITY_LIMITS.titleMax}`}
          returnKeyType="next"
        />

        <TextField
          label={kind === 'question' ? 'Details' : kind === 'event' ? 'Event details' : 'Your take'}
          placeholder={placeholders.body}
          value={body}
          onChangeText={setBody}
          maxLength={COMMUNITY_LIMITS.bodyMax}
          multiline
          error={bodyError}
          hint={`${body.length}/${COMMUNITY_LIMITS.bodyMax}`}
          style={s.bodyInput}
        />


        <Checkbox
          checked={spoiler}
          onChange={(v) => {
            setSpoiler(v);
            setSpoilerTouched(true);
          }}
          accessibilityLabel="Contains spoilers"
          label={
            <View>
              <Text>Contains spoilers</Text>
              <Text variant="caption">The text is hidden until someone taps to read it. Keep spoilers out of the title.</Text>
            </View>
          }
        />

        <SwitchRow
          title={T('safety.markSensitive.title')}
          subtitle={T('safety.markSensitive.body')}
          value={sensitive}
          onValueChange={setSensitive}
          divider={false}
          testID="post-sensitive"
        />

        <Text variant="caption" style={s.guideline}>
          Keep it respectful. Posts that target players get removed.
        </Text>

        <Button title={submitLabel} onPress={() => void submit()} loading={submitting} disabled={(touched && !valid) || blockedByBan} />
      </Screen>
    </>
  );
}

const useStyles = makeStyles((t) =>
  StyleSheet.create({
    section: { marginBottom: spacing.lg },
    sectionLabel: { marginBottom: spacing.sm },
    sectionHint: { marginTop: spacing.sm },
    kinds: {},
    kind: {
      flexDirection: 'row',
      alignItems: 'center',
      minHeight: 56,
      paddingVertical: spacing.sm,
      gap: spacing.md,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: designTokens(t).hairline,
    },
    kindSelected: {},
    kindTitle: { fontSize: fontSize.md },
    kindHint: { color: t.colors.textMuted, lineHeight: 16, marginTop: 2 },
    images: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
    imageTile: {
      width: 76,
      height: 76,
      borderRadius: t.radius.md,
      overflow: 'hidden',
      backgroundColor: t.colors.surface,
    },
    imageAdd: {
      alignItems: 'center',
      justifyContent: 'center',
      gap: 2,
      borderWidth: 1,
      borderStyle: 'dashed',
      borderColor: t.colors.border,
    },
    imageRemove: {
      position: 'absolute',
      top: 4,
      right: 4,
      width: 22,
      height: 22,
      borderRadius: 11,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: 'rgba(0,0,0,0.6)',
    },
    error: { color: t.colors.danger, marginTop: spacing.xs },
    bodyInput: { minHeight: 180 },
    guideline: { marginBottom: spacing.lg },
  }),
);
