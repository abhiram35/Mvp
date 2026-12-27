import { Image } from 'expo-image';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { BackHandler, FlatList, ScrollView, StyleSheet, View } from 'react-native';
import { Alert } from '../../lib/dialog';
import { Button, Chip, ChipRow, EmptyState, ErrorState, LiveDot, ScreenHeader, Text } from '../../components/ui';
import { DuoReveal } from './DuoReveal';
import { GameCarousel } from './GameCarousel';
import { LoadoutLine, type LoadoutOption } from './LoadoutLine';
import { useReducedMotion } from './motion';
import { initialQueue, queueReducer, STYLE_STOPS, styleStopIndex } from './queue';
import { QueueButton } from './QueueButton';
import { RadarSearch } from './RadarSearch';
import { asDuoWith, asGender, DUO_WITH_OPTIONS, duoWithLabel, hiddenFromChoosers, toggleDuoWith } from './gender';
import { setDuoIdentity } from './genderApi';
import { rotateMatches } from './rotation';
import { readSeen, recordSeen } from './seen';
import { StyleSlider } from './StyleSlider';
import { playersLabel, usePlayerCount } from './api';
import { gameArtUrl, isSquadable } from '../games/art';
import { fetchGames, useGames } from '../games/useGames';
import { markStartHere } from '../startHere/progress';
import { logFirstDuoQueue } from '../telemetry';
import { REGIONS, regionLabel } from '../lfg/format';
import { useBlockedIds } from '../safety/blocks';
import { fetchMyGameIds, findSquadmates } from '../squad/api';
import { SquadmateCard } from '../squad/SquadmateCard';
import { useSquadInvites } from '../party/useSquadInvites';
import { openDm } from '../../lib/actions';
import { scriptTextStyle, useLanguage, useT } from '../../lib/i18n';
import { errorMessage } from '../../lib/supabase';
import { LANGUAGES, type DuoWith, type Game, type PlayStyle, type Region, type SquadmateMatch } from '../../lib/types';
import { useAuth, useUserId } from '../../providers/AuthProvider';
import { makeStyles, spacing, useTheme } from '../../theme';

/** Searches shorter than this still show the radar briefly, so the result doesn't flash in. */
const MIN_SEARCH_MS = 1600;

const openProfile = (id: string) => router.push({ pathname: '/user/[id]', params: { id } });

/**
 * The duo finder: pick a game, set a loadout, queue up, meet your match. Lives in the Duo
 * section of the Play hub. While a search / result overlay covers it, `onImmersiveChange(true)`
 * lets the hub hide its own chrome (player bar, section switch) so the overlay is full screen.
 */
export function DuoFinder({
  onImmersiveChange,
  onSearchingChange,
  cancelRef,
}: {
  onImmersiveChange?: (immersive: boolean) => void;
  /** True while the radar is searching (the Play hub shows a "searching" card + Cancel while it is hidden). */
  onSearchingChange?: (searching: boolean) => void;
  /** Filled with a function that cancels the running search (for the hub's Cancel button). */
  cancelRef?: { current: (() => void) | null };
}) {
  const T = useT();
  const lang = useLanguage();
  const t = useTheme();
  const s = useStyles();
  const reduced = useReducedMotion();
  const myId = useUserId();
  const { profile, refreshProfile } = useAuth();
  const { games, loading: gamesLoading, byId } = useGames();
  const { blockedIds } = useBlockedIds();
  const squadInvites = useSquadInvites();

  const [pickedGameId, setGameId] = useState<string | null>(null);
  const [region, setRegion] = useState<Region | null>(null);
  const [language, setLanguage] = useState<string | null>(null);
  const [playStyle, setPlayStyle] = useState<PlayStyle | null>(null);
  // "Duo with" lives on my profile (private, both ways on the server). Null = not changed here yet.
  const [duoWithEdit, setDuoWithEdit] = useState<DuoWith[] | null>(null);
  const duoWith = duoWithEdit ?? asDuoWith(profile?.duo_with);
  const myGender = asGender(profile?.gender);
  const duoSave = useRef<Promise<unknown> | null>(null);
  const changeDuoWith = (next: DuoWith[]) => {
    setDuoWithEdit(next);
    // A search started right after waits for this save, so the server matches on the new choice.
    duoSave.current = setDuoIdentity(myGender, next).then(
      () => refreshProfile(),
      (e: unknown) => {
        setDuoWithEdit(null);
        Alert.alert("Couldn't save who you duo with", errorMessage(e));
      },
    );
  };
  const [results, setResults] = useState<SquadmateMatch[]>([]);
  /** This scan's players in reveal order: ones I haven't been shown first (see rotation.ts). */
  const [order, setOrder] = useState<SquadmateMatch[]>([]);
  /** The revealed player was shown before: nobody new matches right now. */
  const [repeat, setRepeat] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const [queue, dispatch] = useReducer(queueReducer, initialQueue);
  const reqId = useRef(0);

  const squadGames = useMemo(() => games.filter(isSquadable), [games]);
  // Until the player (or their profile) picks one, use the first game so Queue up works straight away.
  const gameId = pickedGameId ?? squadGames[0]?.id ?? null;
  const game = byId(gameId);
  const playerCount = usePlayerCount(gameId);

  // Default the game to the first squadable one on my profile.
  useEffect(() => {
    if (!myId) return;
    let active = true;
    void (async () => {
      let ids: string[];
      try {
        ids = await fetchMyGameIds(myId);
      } catch {
        return; // non-critical: the player just picks a game
      }
      let all: Game[] | null = null;
      try {
        all = await fetchGames();
      } catch {
        all = null;
      }
      if (!all) return; // can't tell which games are squadable; let the player pick
      const first = ids.find((id) => {
        const g = all.find((x) => x.id === id);
        return !!g && isSquadable(g);
      });
      if (active && first) setGameId((cur) => cur ?? first);
    })();
    return () => {
      active = false;
    };
  }, [myId]);

  const regionOptions = useMemo<LoadoutOption<Region>[]>(
    () => [{ value: null, label: T('duo.anyRegion') }, ...REGIONS.map((r) => ({ value: r, label: regionLabel(r) }))],
    [T],
  );
  const languageOptions = useMemo<LoadoutOption<string>[]>(
    () => [{ value: null, label: T('duo.anyLanguage') }, ...Array.from(new Set([...(profile?.languages ?? []), ...LANGUAGES])).map((l) => ({ value: l, label: l }))],
    [profile?.languages, T],
  );

  const shownOk = useCallback((m: SquadmateMatch) => !blockedIds.has(m.profile.id) && m.profile.id !== myId, [blockedIds, myId]);
  const visible = useMemo(() => results.filter(shownOk), [results, shownOk]);
  const current = queue.phase === 'found' ? order.find(shownOk) : undefined;

  const runSearch = async () => {
    if (!gameId) return;
    const id = ++reqId.current;
    setShowAll(false);
    dispatch({ type: 'queue' });
    logFirstDuoQueue();
    void markStartHere('duoQueued', myId);
    const started = Date.now();
    const wait = async () => {
      const left = (reduced ? 0 : MIN_SEARCH_MS) - (Date.now() - started);
      if (left > 0) await new Promise((r) => setTimeout(r, left));
    };
    try {
      await duoSave.current;
      const rows = await findSquadmates({ gameId, region, language, playStyle });
      const seen = myId ? await readSeen(myId, gameId) : [];
      await wait();
      if (id !== reqId.current) return;
      // Someone I haven't been shown comes first; a player repeats only once I've seen everyone.
      const ordered = rotateMatches(rows.filter(shownOk), seen);
      const first = ordered[0];
      setResults(rows);
      setOrder(ordered);
      setRepeat(!!first && seen.includes(first.profile.id));
      if (first && myId) void recordSeen(myId, gameId, first.profile.id);
      dispatch({ type: 'results', count: ordered.length });
    } catch (e) {
      await wait();
      if (id !== reqId.current) return;
      dispatch({ type: 'error', message: (e as { message?: string })?.message ?? T('common.somethingWrong') });
    }
  };

  const leave = useCallback((type: 'cancel' | 'back') => {
    reqId.current++; // drop any search still in flight
    setShowAll(false);
    dispatch({ type });
  }, []);

  const overlayOpen = queue.phase !== 'idle';
  useEffect(() => {
    onImmersiveChange?.(overlayOpen);
    return () => onImmersiveChange?.(false);
  }, [overlayOpen, onImmersiveChange]);
  const searching = queue.phase === 'searching';
  useEffect(() => {
    onSearchingChange?.(searching);
  }, [searching, onSearchingChange]);
  useEffect(() => {
    if (!cancelRef) return;
    cancelRef.current = () => leave('cancel');
    return () => {
      cancelRef.current = null;
    };
  }, [cancelRef, leave]);
  // Android back closes the overlay (list → reveal → lobby) instead of leaving the tab.
  useFocusEffect(
    useCallback(() => {
      if (!overlayOpen) return;
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        if (showAll) setShowAll(false);
        else leave(queue.phase === 'searching' ? 'cancel' : 'back');
        return true;
      });
      return () => sub.remove();
    }, [overlayOpen, showAll, leave, queue.phase]),
  );

  const gameName = game?.name ?? T('duo.thisGame');
  const summary = [
    gameName,
    region ? regionLabel(region) : T('duo.anyRegion'),
    language ?? T('duo.anyLanguage'),
    STYLE_STOPS[styleStopIndex(playStyle)].a11y.toLowerCase(),
    ...(duoWith.length > 0 ? [duoWithLabel(duoWith).toLowerCase()] : []),
  ].join(' · ');
  const art = gameArtUrl(game);
  const emptyDuo = {
    title: T('duo.emptyTitle'),
    message: game?.name ? T('duo.emptyMessageGame', { game: game.name }) : T('duo.emptyMessage'),
    cta: T('duo.emptyCta', { game: gameName }),
  };

  return (
    <>
      <View style={{ flex: 1 }}>
        {art ? (
          <Image
            source={{ uri: art }}
            blurRadius={40}
            contentFit="cover"
            transition={300}
            style={[s.backdrop, { opacity: t.dark ? 0.3 : 0.16 }]}
            accessibilityIgnoresInvertColors
          />
        ) : null}
        <ScrollView
          contentContainerStyle={s.content}
          keyboardShouldPersistTaps="handled"
          // Hide the lobby from screen readers while an overlay covers it (Android has no accessibilityViewIsModal).
          importantForAccessibility={overlayOpen ? 'no-hide-descendants' : 'auto'}
          accessibilityElementsHidden={overlayOpen}
        >
          <ScreenHeader title={T('duo.title')} rule={false} kicker={T('duo.kicker')} />
          <View style={s.countRow}>
            {playerCount !== null && game ? <LiveDot label={T('duo.playersOnline', { players: playersLabel(playerCount), game: game.name })} /> : <Text variant="label" style={scriptTextStyle(lang, 14)}>{T('duo.pickPrompt')}</Text>}
          </View>

          <Text variant="label" style={[s.kicker, scriptTextStyle(lang, 14)]}>
            {T('duo.pickGame')}
          </Text>
          {gamesLoading && squadGames.length === 0 ? (
            <Text muted style={{ marginVertical: spacing.lg }}>
              {T('duo.loadingGames')}
            </Text>
          ) : (
            <GameCarousel games={squadGames} value={gameId} onChange={setGameId} reduced={reduced} />
          )}

          <LoadoutLine
            region={region}
            regionOptions={regionOptions}
            onRegion={setRegion}
            language={language}
            languageOptions={languageOptions}
            onLanguage={setLanguage}
            reduced={reduced}
          />

          <View style={{ marginTop: spacing.lg }}>
            <StyleSlider value={playStyle} onChange={setPlayStyle} reduced={reduced} />
          </View>

          <View style={{ marginTop: spacing.lg }}>
            <Text variant="label" style={[s.kicker, { marginBottom: spacing.sm }]}>
              Duo with
            </Text>
            <ChipRow>
              <Chip label="Anyone" selected={duoWith.length === 0} onPress={() => changeDuoWith([])} />
              {DUO_WITH_OPTIONS.map((o) => (
                <Chip key={o.value} label={o.label} selected={duoWith.includes(o.value)} onPress={() => changeDuoWith(toggleDuoWith(duoWith, o.value))} />
              ))}
            </ChipRow>
            <Text variant="caption" style={{ marginTop: spacing.sm }}>
              {hiddenFromChoosers(myGender)
                ? "Players who pick who they duo with won't see you until you add your gender in Edit profile."
                : 'Matching works both ways: you only meet players who also want to duo with you.'}
            </Text>
          </View>

          <View style={{ marginTop: spacing.xl }}>
            <QueueButton title={T('duo.queue')} onPress={() => void runSearch()} disabled={!gameId} reduced={reduced} />
          </View>
        </ScrollView>

        {queue.phase === 'searching' ? <RadarSearch summary={summary} onCancel={() => leave('cancel')} reduced={reduced} /> : null}

        {/* The reveal stays mounted under "All results", so its intro doesn't replay on the way back. */}
        {queue.phase === 'found' && current ? (
          <DuoReveal
            me={profile ?? null}
            match={current}
            total={visible.length}
            repeat={repeat}
            revealKey={queue.revealKey}
            gameName={gameName}
            onMessage={() => void openDm(current.profile.id)}
            onSquadUp={() => void squadInvites.invite(current.profile.id, current.profile.display_name || current.profile.username)}
            squad={squadInvites.states[current.profile.id]}
            onProfile={() => openProfile(current.profile.id)}
            onRescan={() => void runSearch()}
            onBack={() => leave('back')}
            onSeeAll={() => setShowAll(true)}
            hidden={showAll}
            reduced={reduced}
          />
        ) : null}

        {queue.phase === 'found' && showAll ? (
          <View style={[StyleSheet.absoluteFill, { backgroundColor: t.colors.bg }]} accessibilityViewIsModal>
            <FlatList
              data={visible}
              keyExtractor={(m) => m.profile.id}
              contentContainerStyle={s.list}
              ListHeaderComponent={
                <View style={{ marginBottom: spacing.md }}>
                  <ScreenHeader title={T('duo.foundTitle', { n: visible.length })} rule={false} kicker={T('duo.foundKicker')} subtitle={summary} />
                  <Button title={T('duo.backToReveal')} variant="secondary" icon="arrow-back" size="sm" onPress={() => setShowAll(false)} />
                </View>
              }
              extraData={squadInvites.states}
              renderItem={({ item }) => (
                <SquadmateCard
                  match={item}
                  onPress={() => openProfile(item.profile.id)}
                  onMessage={() => void openDm(item.profile.id)}
                  onSquadUp={() => void squadInvites.invite(item.profile.id, item.profile.display_name || item.profile.username)}
                  squad={squadInvites.states[item.profile.id]}
                />
              )}
            />
          </View>
        ) : null}

        {queue.phase === 'empty' || (queue.phase === 'found' && !current) ? (
          <View style={[StyleSheet.absoluteFill, s.overlay, { backgroundColor: t.colors.bg }]} accessibilityViewIsModal>
            <EmptyState
              icon="radio-outline"
              title={emptyDuo.title}
              message={emptyDuo.message}
              action={
                <View style={{ gap: spacing.sm, alignSelf: 'stretch' }}>
                  <Button title={emptyDuo.cta} icon="add" onPress={() => router.push('/lfg/new')} />
                  <Button title={T('duo.changeLoadout')} variant="secondary" onPress={() => leave('back')} />
                </View>
              }
            />
          </View>
        ) : null}

        {queue.phase === 'error' ? (
          <View style={[StyleSheet.absoluteFill, s.overlay, { backgroundColor: t.colors.bg }]} accessibilityViewIsModal>
            <ErrorState message={queue.error ?? T('common.somethingWrong')} onRetry={() => void runSearch()} />
            <Button title={T('common.back')} variant="ghost" onPress={() => leave('back')} />
          </View>
        ) : null}
      </View>
    </>
  );
}

const useStyles = makeStyles((t) =>
  StyleSheet.create({
    backdrop: { position: 'absolute', left: -40, right: -40, top: -60, height: 320 },
    content: { paddingHorizontal: spacing.lg, paddingBottom: spacing.xxl },
    countRow: { marginTop: -spacing.xs, marginBottom: spacing.lg },
    kicker: { fontFamily: t.fonts.heading, letterSpacing: 2, textTransform: 'uppercase' },
    list: { paddingHorizontal: spacing.lg, paddingBottom: spacing.xxl },
    overlay: { justifyContent: 'center', padding: spacing.lg },
  }),
);
