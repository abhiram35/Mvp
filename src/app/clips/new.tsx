// Share a clip: upload a video from the phone (shrunk on the phone, plays in Vinq) or paste a
// YouTube / Twitch / Medal link; then pick the game and add a title and caption.
import * as Clipboard from 'expo-clipboard';
import { router, Stack } from 'expo-router';
import { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Alert } from '../../lib/dialog';
import { Button, ErrorState, LoadingState, Screen, SegmentedControl, Text, TextField } from '../../components/ui';
import { ClipVideo } from '../../features/clips/ClipVideo';
import { MAX_CLIP_SECONDS, pickClipVideo, uploadClip, type PickedClipVideo, type UploadStage } from '../../features/clips/upload';
import { confirmKindness } from '../../lib/kindnessPrompt';
import { isClipUploadOffError } from '../../lib/serverErrors';
import { clipErrorMessage, postClip, setClipGameLabel } from '../../features/clips/api';
import { logFirstClipPosted } from '../../features/telemetry';
import { ClipMedia } from '../../features/clips/ClipMedia';
import { CLIP_LIMITS, clipCupChoices, keepCupChoice, OTHER_GAME_ID, parseClipUrl, PLATFORM_LABELS, validateClipDraft } from '../../features/clips/logic';
import { GameTagField, type GameTag } from '../../features/games/GameTagField';
import { HorizontalChips } from '../../features/lfg/HorizontalChips';
import { fetchMyClipTournaments, useLoader } from '../../features/tournaments/api';
import { SwitchRow } from '../../features/notifications/PrefsParts';
import { useT } from '../../lib/i18n';
import { useNow } from '../../lib/hooks';
import { useUserId } from '../../providers/AuthProvider';
import { useGames } from '../../features/games/useGames';
import { BannedBanner } from '../../features/moderation/BannedBanner';
import { useMyStatus } from '../../features/moderation/useMyStatus';
import { makeStyles, spacing, useDesign, useTheme } from '../../theme';

export default function NewClipScreen() {
  const t = useTheme();
  const d = useDesign();
  const s = useStyles();
  const T = useT();
  const { byId, loading: gamesLoading, error: gamesError } = useGames();
  const { banned } = useMyStatus();
  const myId = useUserId();
  const now = useNow(60_000);
  // Optional cup link: tournaments one of my teams entered (or I organise). Clips linked to a
  // cup fill the Cups feed; the server checks the same rule.
  const myCups = useLoader(() => (myId ? fetchMyClipTournaments(myId) : Promise.resolve([])), `clip-cups:${myId ?? ''}`);

  const [mode, setMode] = useState<'upload' | 'link'>('upload');
  const [video, setVideo] = useState<PickedClipVideo | null>(null);
  const [stage, setStage] = useState<{ stage: UploadStage; progress?: number } | null>(null);
  const [url, setUrl] = useState('');
  // Tag a game (optional): a catalogue game, or any game by name (0036, stored on 'other').
  const [gameTag, setGameTag] = useState<GameTag>(null);
  const gameId = gameTag?.kind === 'game' ? gameTag.gameId : null;
  const postGameId = gameId ?? OTHER_GAME_ID;
  const customGame = gameTag?.kind === 'custom' ? gameTag.label : null;
  const [title, setTitle] = useState('');
  const [caption, setCaption] = useState('');
  const [cupPick, setCupPick] = useState<string | null>(null);
  const [sensitive, setSensitive] = useState(false);
  const [touched, setTouched] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const parsed = useMemo(() => parseClipUrl(url), [url]);
  const draftErrors = validateClipDraft({ url, gameId, title, caption });
  // Upload mode needs a video instead of a link.
  const errors: Partial<Record<'url' | 'game' | 'title' | 'caption' | 'video', string>> =
    mode === 'upload' ? { ...draftErrors, url: undefined, ...(video ? {} : { video: 'Choose a video' }) } : draftErrors;
  const valid = Object.values(errors).every((e) => !e);
  // Live link validation: only complain once something was typed (or on submit).
  const urlError = url.trim() || touched ? errors.url : undefined;
  const game = gameId ? byId(gameId) : undefined;
  const cups = useMemo(() => clipCupChoices(myCups.data ?? [], gameId, now), [myCups.data, gameId, now]);
  // Changing the game drops a cup of another game.
  const tournamentId = keepCupChoice(cupPick, cups);

  const paste = async () => {
    try {
      const text = (await Clipboard.getStringAsync()).trim();
      if (text) setUrl(text);
    } catch {
      // Clipboard unavailable: the field still works.
    }
  };

  const chooseVideo = async () => {
    try {
      const res = await pickClipVideo();
      if (res.ok) setVideo(res.video);
      else if (res.reason === 'denied') Alert.alert('Permission needed', 'Allow access to your videos in Settings to upload a clip.');
      else if (res.reason === 'too_long') Alert.alert('That video is too long', `Clips can be up to ${MAX_CLIP_SECONDS} seconds. Trim it in your gallery first.`);
    } catch {
      Alert.alert("Couldn't open your videos", 'Please try again.');
    }
  };

  const submit = async () => {
    setTouched(true);
    if (!valid || submitting || banned) return;
    if (!(await confirmKindness(title, caption))) return;
    setSubmitting(true);
    try {
      const id =
        mode === 'upload' && video && myId
          ? await uploadClip(
              myId,
              video,
              { gameId: postGameId, title, caption: caption.trim() || null, tournamentId, sensitive },
              (st, progress) => setStage({ stage: st, progress }),
            )
          : await postClip({ url, gameId: postGameId, title, caption, tournamentId, sensitive });
      if (customGame) {
        // The clip is posted either way; a failed name just leaves it untagged.
        await setClipGameLabel(id, customGame).catch(() => undefined);
      }
      logFirstClipPosted();
      router.replace({ pathname: '/clips/[id]', params: { id } });
    } catch (e) {
      if (mode === 'upload' && isClipUploadOffError(e)) {
        Alert.alert("Video uploads aren't on yet", 'Paste a YouTube, Twitch or Medal link for now. Uploads switch on soon.');
        setMode('link');
      } else {
        Alert.alert("Couldn't share clip", clipErrorMessage(e));
      }
      setSubmitting(false);
      setStage(null);
    }
  };

  const header = <Stack.Screen options={{ title: 'Share a clip' }} />;
  if (gamesLoading) {
    return (
      <Screen edges={['bottom']}>
        {header}
        <LoadingState />
      </Screen>
    );
  }
  if (gamesError) {
    return (
      <Screen edges={['bottom']}>
        {header}
        <ErrorState message={gamesError} />
      </Screen>
    );
  }

  return (
    <Screen scroll edges={['bottom']}>
      {header}
      {banned ? <BannedBanner force /> : null}
      <View style={{ height: spacing.lg }} />

      <SegmentedControl
        variant="pill"
        value={mode}
        onChange={setMode}
        options={[
          { value: 'upload', label: 'Upload video' },
          { value: 'link', label: 'Paste link' },
        ]}
        accessibilityLabel="How to share"
      />
      <View style={{ height: spacing.lg }} />

      {mode === 'upload' ? (
        <View style={{ marginBottom: spacing.lg }}>
          {video ? (
            <View style={[s.preview, s.videoPreview, { borderRadius: d.lang.corner === 'soft' ? t.radius.lg : t.radius.md }]}>
              <ClipVideo uri={video.uri} playing muted fit="contain" />
              <View style={s.previewBadge}>
                <Text variant="kicker" style={{ color: '#FFFFFF' }}>
                  {`${Math.round(video.durationS)} s`}
                </Text>
              </View>
            </View>
          ) : (
            <Text muted style={{ marginBottom: spacing.md }}>
              {`Pick a clip up to ${MAX_CLIP_SECONDS} seconds from your gallery. Vertical videos look best, like Reels and Shorts. Vinq keeps up to 1080p, shrinks big files on your phone and removes location data.`}
            </Text>
          )}
          <Button
            title={video ? 'Choose another video' : 'Choose a video'}
            icon="videocam-outline"
            variant={video ? 'secondary' : 'primary'}
            onPress={() => void chooseVideo()}
            disabled={banned || submitting}
          />
          {touched && errors.video ? (
            <Text variant="caption" style={{ color: t.colors.danger, marginTop: spacing.sm }}>
              {errors.video}
            </Text>
          ) : null}
        </View>
      ) : (
        <Text muted style={{ marginBottom: spacing.lg }}>
          Paste a link from YouTube (videos and Shorts), Twitch or Medal. Vinq links to it; the video stays where it is.
        </Text>
      )}

      {mode === 'link' ? (
        <>
      <TextField
        label="Clip link"
        value={url}
        onChangeText={setUrl}
        placeholder="https://youtu.be/…"
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType="url"
        inputMode="url"
        textContentType="URL"
        editable={!banned}
        error={urlError}
        hint={parsed ? `${PLATFORM_LABELS[parsed.platform]} link ✓` : 'YouTube, Twitch or Medal · https only'}
      />
      {!url.trim() && !banned ? (
        <Button title="Paste link" icon="clipboard-outline" variant="secondary" size="sm" onPress={() => void paste()} style={{ alignSelf: 'flex-start', marginTop: -spacing.sm, marginBottom: spacing.lg }} />
      ) : null}

      {parsed ? (
        <View
          style={[s.preview, { borderRadius: d.lang.corner === 'soft' ? t.radius.lg : t.radius.md }]}
          accessible
          accessibilityLabel={`Preview: ${PLATFORM_LABELS[parsed.platform]} clip${title.trim() ? `, ${title.trim()}` : ''}`}
        >
          <ClipMedia
            compact
            clip={{ platform: parsed.platform, video_id: parsed.videoId, title: title.trim() || 'Your clip title', game_id: gameId }}
            game={game}
          />
          <View style={s.previewBadge}>
            <Text variant="kicker" style={{ color: '#FFFFFF' }}>
              {PLATFORM_LABELS[parsed.platform]}
            </Text>
          </View>
        </View>
      ) : null}
        </>
      ) : null}

      <GameTagField value={gameTag} onChange={setGameTag} label="Game (optional)" hint="Tag the game so players find your clip. Any game works." />

      {cups.length > 0 ? (
        <View style={{ marginBottom: spacing.lg }}>
          <HorizontalChips
            label="Tournament (optional)"
            allLabel="None"
            options={cups.map((c) => ({ value: c.id, label: c.name }))}
            value={tournamentId}
            onChange={setCupPick}
          />
          <Text variant="caption" muted style={{ marginTop: spacing.xs }}>
            {tournamentId ? 'This clip will also show in the Cups feed.' : 'Played this in a cup your team entered? Link it to show it in Cups.'}
          </Text>
        </View>
      ) : null}

      <TextField
        label="Title"
        value={title}
        onChangeText={setTitle}
        placeholder="e.g. 1v4 clutch on Ascent"
        maxLength={CLIP_LIMITS.titleMax + 20}
        editable={!banned}
        error={touched || title.trim().length > CLIP_LIMITS.titleMax ? errors.title : undefined}
        hint={`${title.trim().length}/${CLIP_LIMITS.titleMax}`}
      />
      <TextField
        label="Caption (optional)"
        value={caption}
        onChangeText={setCaption}
        placeholder="What happened? Keep it about the game."
        multiline
        maxLength={CLIP_LIMITS.captionMax + 50}
        editable={!banned}
        error={errors.caption}
        hint={`${caption.trim().length}/${CLIP_LIMITS.captionMax}`}
      />

      <SwitchRow
        title={T('safety.markSensitive.title')}
        subtitle={T('safety.markSensitive.body')}
        value={sensitive}
        onValueChange={setSensitive}
        disabled={banned}
        divider={false}
        testID="clip-sensitive"
      />

      <Button
        title={
          banned
            ? 'Sharing is paused'
            : stage?.stage === 'compressing'
              ? `Shrinking video ${Math.round((stage.progress ?? 0) * 100)}%…`
              : stage?.stage === 'uploading'
                ? 'Uploading…'
                : stage?.stage === 'posting'
                  ? 'Posting…'
                  : 'Share clip'
        }
        icon="film-outline"
        onPress={() => void submit()}
        loading={submitting}
        disabled={banned || (touched && !valid)}
      />
      {banned ? (
        <Text muted style={{ marginTop: spacing.md, textAlign: 'center' }}>
          Your account is paused, so you can&apos;t share clips right now.
        </Text>
      ) : null}
    </Screen>
  );
}

const useStyles = makeStyles(() =>
  StyleSheet.create({
    preview: { height: 200, overflow: 'hidden', marginBottom: spacing.lg },
    videoPreview: { height: 260, backgroundColor: '#000' },
    previewBadge: { position: 'absolute', top: spacing.sm, left: spacing.sm, backgroundColor: 'rgba(0,0,0,0.55)', paddingHorizontal: spacing.sm, paddingVertical: 2, borderRadius: 4 },
  }),
);
