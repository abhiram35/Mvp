import { Ionicons } from '@expo/vector-icons';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { FlatList, Pressable, RefreshControl, StyleSheet, View } from 'react-native';
import { Alert } from '../../lib/dialog';
import { Button, Card, EmptyState, ErrorState, LoadingState, Screen, SectionHeader, SegmentedControl, SelectField, Text } from '../../components/ui';
import { fitsServers, gameServers, serverLabel, serversLine } from '../../features/scrims/servers';
import { useGames } from '../../features/games/useGames';
import { HorizontalChips } from '../../features/lfg/HorizontalChips';
import { fetchFeaturedScrims, fetchIncomingChallenges, fetchMyInvites, fetchMyScrims, fetchMyTeams, fetchOpenScrims, requestScrim, useLoader } from '../../features/scrims/api';
import { ScrimCard, teamLabel } from '../../features/scrims/components';
import { LadderTab } from '../../features/scrims/LadderTab';
import { RecruitTab } from '../../features/scrims/RecruitTab';
import { alertScrimError } from '../../features/scrims/scrimErrors';
import { boardCounts, boardCountsLabel, challengerTeams, isScrimGame } from '../../features/scrims/logic';
import type { Scrim } from '../../features/scrims/types';
import { TournamentsTab } from '../../features/tournaments/TournamentsTab';
import { useSpace } from '../../features/space/SpaceProvider';
import { useNow } from '../../lib/hooks';
import { useUserId } from '../../providers/AuthProvider';
import { makeStyles, spacing, useTheme } from '../../theme';

type Row = { kind: 'header'; title: string; key: string; index?: number } | { kind: 'scrim'; scrim: Scrim; mine: boolean; key: string };
type Section = 'practice' | 'recruit' | 'ladder' | 'tournaments';

const SECTIONS = [
  { value: 'practice' as const, label: 'Practice' },
  { value: 'recruit' as const, label: 'Recruit' },
  { value: 'ladder' as const, label: 'Ladder' },
  { value: 'tournaments' as const, label: 'Tournaments' },
];
const SECTION_TABS: readonly string[] = SECTIONS.map((x) => x.value);

/** Practice | Recruit | Ladder | Tournaments switch at the top of the Scrims section. */
function SectionSwitch({ value, onChange }: { value: Section; onChange: (v: Section) => void }) {
  // `fit`: four labels hug their text so "Tournaments" never truncates on 360pt phones.
  return <SegmentedControl value={value} options={SECTIONS} onChange={onChange} fit accessibilityLabel="Scrims view" style={{ marginBottom: spacing.lg }} />;
}

export default function ScrimBoardScreen() {
  const t = useTheme();
  const s = useStyles();
  const myId = useUserId();
  const now = useNow(30_000);
  const { games, byId } = useGames();
  const scrimGames = useMemo(() => games.filter(isScrimGame), [games]);
  // Opens on your Game Space's game when scrims exist for it.
  const space = useSpace();
  // Follows the space (when scrims exist for its game) until you pick a game here yourself.
  const [picked, setPicked] = useState<{ id: string | null } | null>(null);
  const spaceScrimGame = space.gameId && scrimGames.some((g) => g.id === space.gameId) ? space.gameId : null;
  const gameId = picked ? picked.id : spaceScrimGame;
  const setGameId = useCallback((id: string | null) => setPicked({ id }), []);
  const params = useLocalSearchParams<{ tab?: string }>();
  const [section, setSection] = useState<Section>(SECTION_TABS.includes(params.tab ?? '') ? (params.tab as Section) : 'practice');
  const [challenging, setChallenging] = useState<string | null>(null);

  const mine = useLoader(
    useCallback(async () => {
      if (!myId) return { teams: [], scrims: [] as Scrim[], challenges: [] as Scrim[], invites: 0 };
      const [teams, invites] = await Promise.all([fetchMyTeams(myId), fetchMyInvites(myId)]);
      const ids = teams.map((m) => m.team.id);
      const [scrims, challenges] = await Promise.all([fetchMyScrims(ids), fetchIncomingChallenges(ids)]);
      return { teams, scrims, challenges, invites: invites.length };
    }, [myId]),
    `mine-${myId}`,
  );
  const featured = useLoader(fetchFeaturedScrims, 'featured');
  const board = useLoader(
    useCallback(() => fetchOpenScrims(gameId, null), [gameId]),
    `board-${gameId}`,
  );

  const myTeams = useMemo(() => mine.data?.teams ?? [], [mine.data]);
  const myTeamIds = useMemo(() => new Set(myTeams.map((m) => m.team.id)), [myTeams]);
  const captainOf = myTeams.filter((m) => m.role === 'captain');

  // Server filter (0038): my teams' servers by game; "mine" until I pick something else.
  const myServers = useMemo(() => {
    const byGame = new Map<string, Set<string>>();
    for (const m of myTeams) byGame.set(m.team.game_id, new Set([...(byGame.get(m.team.game_id) ?? []), ...(m.team.servers ?? [])]));
    return byGame;
  }, [myTeams]);
  const hasMyServers = [...myServers.values()].some((x) => x.size > 0);
  const [serverPick, setServerPick] = useState<string | null | undefined>(undefined);
  const serverFilter = serverPick === undefined ? (hasMyServers ? 'mine' : null) : serverPick;
  const serverChoices = useMemo(() => {
    const ids = new Map<string, string>();
    for (const g of gameId ? [gameId] : scrimGames.map((x) => x.id)) for (const sv of gameServers(g)) ids.set(sv.id, sv.label);
    const mineLine = serversLine([...new Set([...myServers.entries()].filter(([g]) => !gameId || g === gameId).flatMap(([, set]) => [...set]))]);
    return [
      ...(hasMyServers ? [{ value: 'mine', label: "My team's servers", description: mineLine ?? undefined }] : []),
      ...[...ids.entries()].map(([value, label]) => ({ value, label })),
    ];
  }, [gameId, scrimGames, myServers, hasMyServers]);
  const serverOk = useCallback(
    (x: Scrim) =>
      !serverFilter ? true : serverFilter === 'mine' ? fitsServers(x.server, myServers.get(x.game_id) ?? new Set()) : x.server === serverFilter,
    [serverFilter, myServers],
  );

  const rows = useMemo<Row[]>(() => {
    const out: Row[] = [];
    const feat = (featured.data ?? []).filter((x) => !gameId || x.game_id === gameId);
    const featIds = new Set(feat.map((x) => x.id));
    if (feat.length > 0) {
      out.push({ kind: 'header', title: 'Featured', key: 'h-feat', index: out.filter((r) => r.kind === 'header').length + 1 });
      feat.forEach((x) => out.push({ kind: 'scrim', scrim: x, mine: !!(x.host_team_id && myTeamIds.has(x.host_team_id)), key: `f-${x.id}` }));
    }
    const challenges = (mine.data?.challenges ?? []).filter((x) => !gameId || x.game_id === gameId);
    const challengeIds = new Set(challenges.map((x) => x.id));
    if (challenges.length > 0) {
      out.push({ kind: 'header', title: challenges.length === 1 ? 'A team challenged you' : 'Teams challenged you', key: 'h-chal', index: out.filter((r) => r.kind === 'header').length + 1 });
      challenges.forEach((x) => out.push({ kind: 'scrim', scrim: x, mine: false, key: `c-${x.id}` }));
    }
    const myScrims = (mine.data?.scrims ?? []).filter((x) => (!gameId || x.game_id === gameId) && !challengeIds.has(x.id));
    if (myScrims.length > 0) {
      out.push({ kind: 'header', title: 'Your scrims', key: 'h-mine', index: out.filter((r) => r.kind === 'header').length + 1 });
      myScrims.forEach((x) => out.push({ kind: 'scrim', scrim: x, mine: true, key: `m-${x.id}` }));
    }
    const open = (board.data ?? []).filter((x) => (!x.host_team_id || !myTeamIds.has(x.host_team_id)) && !featIds.has(x.id) && serverOk(x));
    out.push({ kind: 'header', title: 'Open scrims', key: 'h-open', index: out.filter((r) => r.kind === 'header').length + 1 });
    open.forEach((x) => out.push({ kind: 'scrim', scrim: x, mine: false, key: `o-${x.id}` }));
    return out;
  }, [mine.data, board.data, featured.data, gameId, myTeamIds, serverOk]);

  const openCount = rows.filter((r) => r.kind === 'scrim' && r.key.startsWith('o-')).length;
  const counts = boardCounts((board.data ?? []).filter(serverOk));

  // Challenge = request this open scrim as my team. One team → confirm here; several → pick on the scrim page.
  const challenge = (scrim: Scrim) => {
    const target = { id: scrim.host_team_id ?? '', game_id: scrim.game_id };
    const teams = challengerTeams(captainOf.map((m) => m.team), target);
    const gameName = byId(scrim.game_id)?.name ?? 'this game';
    if (teams.length === 0) {
      Alert.alert(
        `You need a ${gameName} team`,
        myTeams.some((m) => m.team.game_id === scrim.game_id)
          ? 'Only your team captain can challenge other teams.'
          : `Create a ${gameName} team (you'll be captain) and invite 4+ players, then challenge.`,
        myTeams.some((m) => m.team.game_id === scrim.game_id)
          ? [{ text: 'OK' }]
          : [
              { text: 'Not now', style: 'cancel' },
              { text: 'Create a team', onPress: () => router.push('/teams/new') },
            ],
      );
      return;
    }
    if (teams.length > 1) {
      router.push({ pathname: '/scrims/[id]', params: { id: scrim.id } });
      return;
    }
    const mineTeam = teams[0];
    Alert.alert(`Challenge ${teamLabel(scrim.host)}?`, `Sends a request as ${teamLabel(mineTeam)}. Their captain accepts or declines.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Challenge',
        onPress: () => {
          setChallenging(scrim.id);
          requestScrim(scrim.id, mineTeam.id, null)
            .then(
              () => router.push({ pathname: '/scrims/[id]', params: { id: scrim.id } }),
              (e: unknown) => alertScrimError("Couldn't send the challenge", e, mineTeam.id),
            )
            .finally(() => setChallenging(null));
        },
      },
    ]);
  };
  const refresh = () => {
    void mine.refresh();
    void board.refresh();
    void featured.refresh();
  };

  const header = (
    <View style={s.headerBlock}>
      <SectionSwitch value={section} onChange={setSection} />
      <Text muted>Book practice matches against other teams. Free to play.</Text>
      <Text variant="strong" style={{ marginTop: spacing.xs, marginBottom: spacing.md }} accessibilityLiveRegion="polite">
        {board.data ? boardCountsLabel(counts) : ' '}
      </Text>
      <HorizontalChips options={scrimGames.map((g) => ({ value: g.id, label: g.name }))} value={gameId} onChange={setGameId} allLabel="All games" />
      <View style={{ height: spacing.md }} />
      <SelectField
        label="Server"
        options={serverChoices}
        value={serverFilter}
        onChange={(v) => setServerPick(v)}
        allLabel="Any server"
        hint={serverFilter === 'mine' ? "Scrims on your team's servers, plus ones without a server yet." : serverFilter ? `Only scrims on ${serverLabel(serverFilter)}.` : undefined}
      />

      <View style={s.actions}>
        <Button
          title="Post a scrim"
          icon="add"
          style={{ flex: 1 }}
          onPress={() => router.push(captainOf.length > 0 ? '/scrims/new' : '/teams/new')}
        />
        <Button title="My teams" variant="secondary" icon="people" style={{ flex: 1 }} onPress={() => router.push('/teams')} />
      </View>

      {mine.data && mine.data.invites > 0 ? (
        <Card onPress={() => router.push('/teams')} style={s.notice} accessibilityLabel={`${mine.data.invites} team invites. Open my teams`}>
          <Ionicons name="mail-unread-outline" size={20} color={t.colors.primary} />
          <Text variant="strong" style={{ flex: 1 }}>
            {mine.data.invites === 1 ? 'You have a team invite' : `You have ${mine.data.invites} team invites`}
          </Text>
          <Ionicons name="chevron-forward" size={18} color={t.colors.textMuted} />
        </Card>
      ) : null}
      {mine.data && myTeams.length === 0 ? (
        <Card style={s.notice}>
          <Ionicons name="shield-half-outline" size={20} color={t.colors.primary} />
          <View style={{ flex: 1 }}>
            <Text variant="strong">You need a team to scrim</Text>
            <Text variant="caption">{"Create one and invite 4+ friends, or find a team that's recruiting."}</Text>
          </View>
          <Button title="Find a team" size="sm" variant="secondary" onPress={() => setSection('recruit')} />
        </Card>
      ) : null}
    </View>
  );

  if (section === 'recruit') {
    const recruitGame = gameId ?? scrimGames[0]?.id ?? null;
    return (
      <Screen padded={false} edges={[]}>
        <Stack.Screen options={{ title: 'Scrims' }} />
        <RecruitTab
          gameId={recruitGame}
          gameName={recruitGame ? byId(recruitGame)?.name ?? null : null}
          myTeams={myTeams}
          header={
            <View>
              <SectionSwitch value={section} onChange={setSection} />
              <Text muted style={{ marginBottom: spacing.md }}>
                Short of players? Post an opening. No team? Apply to one or list yourself. One team per game.
              </Text>
              <HorizontalChips options={scrimGames.map((g) => ({ value: g.id, label: g.name }))} value={recruitGame} onChange={(v) => v && setGameId(v)} />
            </View>
          }
        />
      </Screen>
    );
  }

  if (section === 'ladder') {
    const ladderGame = gameId ?? scrimGames[0]?.id ?? null;
    return (
      <Screen padded={false} edges={[]}>
        <Stack.Screen options={{ title: 'Scrims' }} />
        <LadderTab
          gameId={ladderGame}
          myTeams={myTeams}
          header={
            <View>
              <SectionSwitch value={section} onChange={setSection} />
              <Text muted style={{ marginBottom: spacing.md }}>
                Top teams by scrim results. The best can qualify for ladder tournaments.
              </Text>
              <HorizontalChips options={scrimGames.map((g) => ({ value: g.id, label: g.name }))} value={ladderGame} onChange={(v) => v && setGameId(v)} />
            </View>
          }
        />
      </Screen>
    );
  }

  if (section === 'tournaments') {
    return (
      <Screen padded={false} edges={[]}>
        <Stack.Screen options={{ title: 'Scrims' }} />
        <TournamentsTab
          gameId={gameId}
          header={
            <View>
              <SectionSwitch value={section} onChange={setSection} />
              <Text muted style={{ marginBottom: spacing.md }}>
                Free, streamed tournaments hosted by verified organisers.
              </Text>
              <HorizontalChips options={scrimGames.map((g) => ({ value: g.id, label: g.name }))} value={gameId} onChange={setGameId} allLabel="All games" />
            </View>
          }
        />
      </Screen>
    );
  }

  if (board.loading && mine.loading) {
    return (
      <Screen edges={[]}>
        <Stack.Screen options={{ title: 'Scrims' }} />
        <LoadingState label="Loading scrims…" />
      </Screen>
    );
  }

  return (
    <Screen padded={false} edges={[]}>
      <Stack.Screen options={{ title: 'Scrims' }} />
      <FlatList
        data={rows}
        keyExtractor={(r) => r.key}
        contentContainerStyle={s.list}
        ListHeaderComponent={header}
        refreshControl={<RefreshControl refreshing={board.refreshing || mine.refreshing} onRefresh={refresh} tintColor={t.colors.primary} />}
        renderItem={({ item }) =>
          item.kind === 'header' ? (
            <SectionHeader title={item.title} index={item.index} style={{ marginBottom: spacing.sm }} />
          ) : (
            <ScrimCard
              scrim={item.scrim}
              mine={item.mine}
              now={now}
              gameName={gameId ? undefined : byId(item.scrim.game_id)?.name}
              onPress={() => router.push({ pathname: '/scrims/[id]', params: { id: item.scrim.id } })}
              onChallenge={!item.mine && !item.key.startsWith('c-') && !item.scrim.challenged_team_id ? () => challenge(item.scrim) : undefined}
              challengedTeam={item.key.startsWith('c-') ? myTeams.find((m) => m.team.id === item.scrim.challenged_team_id)?.team ?? null : undefined}
              challenging={challenging === item.scrim.id}
            />
          )
        }
        ListFooterComponent={
          board.error ? (
            <ErrorState message={board.error} onRetry={() => void board.reload()} />
          ) : openCount === 0 ? (
            <View style={{ minHeight: 220 }}>
              <EmptyState
                icon="flag-outline"
                title="No open scrims"
                message={captainOf.length > 0 ? 'Post one and other teams can request it.' : 'Check back later, or create a team and post your own.'}
                action={
                  captainOf.length > 0 ? (
                    <Button title="Post the first scrim" icon="add" onPress={() => router.push('/scrims/new')} />
                  ) : (
                    <Button title="Find a lobby instead" icon="flash-outline" variant="secondary" onPress={() => router.push('/lfg')} />
                  )
                }
              />
            </View>
          ) : undefined
        }
      />
      {myTeams.length > 0 ? null : (
        <Pressable accessibilityRole="button" accessibilityLabel="Create a team" onPress={() => router.push('/teams/new')} style={[s.fab, { backgroundColor: t.colors.primary, borderRadius: t.shape.round ? 28 : t.radius.md }]}>
          <Ionicons name="shield-half" size={22} color={t.colors.onPrimary} />
          <Text style={{ color: t.colors.onPrimary, fontFamily: t.fonts.heading }}>Create team</Text>
        </Pressable>
      )}
    </Screen>
  );
}

const useStyles = makeStyles((t) =>
  StyleSheet.create({
    list: { padding: spacing.lg, paddingBottom: 96 },
    headerBlock: { marginBottom: spacing.sm },
    actions: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.lg },
    notice: { marginTop: spacing.md, flexDirection: 'row', alignItems: 'center', gap: spacing.md },
    section: { marginTop: spacing.lg, marginBottom: spacing.sm, fontFamily: t.fonts.heading, letterSpacing: 2, textTransform: 'uppercase' },
    fab: { position: 'absolute', right: spacing.lg, bottom: spacing.xl, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.lg, minHeight: 52 },
  }),
);
