// The "Recruit" part of the Scrims section, per game:
//   • a card with where I stand (captain: roster + "Post an opening"; on a team: "Leave it first";
//     free: "List myself" / my post and applications),
//   • Teams recruiting (openings, Apply) | Players looking (posts, Invite to my team).
// One team per game: on a team for this game, Apply never shows, only "Leave it to apply".
import { router } from 'expo-router';
import { useCallback, useMemo, useState, type ReactElement } from 'react';
import { FlatList, RefreshControl, StyleSheet, View } from 'react-native';
import { Alert } from '../../lib/dialog';
import { Button, Card, EmptyState, ErrorState, LoadingState, SegmentedControl, SelectField, Text } from '../../components/ui';
import { useNow } from '../../lib/hooks';
import { usePlayerName } from '../../lib/safety';
import { errorMessage } from '../../lib/supabase';
import { useUserId } from '../../providers/AuthProvider';
import { makeStyles, spacing, useTheme } from '../../theme';
import { inviteToTeam, useLoader, type MyMembership } from './api';
import { FreeAgentRow, OpeningRow } from './RecruitRows';
import {
  applyState,
  inviteState,
  listingEndsIn,
  playerRoleOptions,
  postOpeningProblem,
  rolesLine,
  rosterLine,
  teamForGame,
} from './recruit';
import { fetchFreeAgents, fetchMyApplications, fetchMyFreeAgentPosts, fetchOpenings, fetchTeamOpenings, fetchTeamSize } from './recruitApi';
import type { BoardOpening, FreeAgent } from './types';

type Mode = 'teams' | 'players';
const MODES = [
  { value: 'teams' as const, label: 'Teams recruiting' },
  { value: 'players' as const, label: 'Players looking' },
];

type Board = { mode: 'teams'; rows: BoardOpening[] } | { mode: 'players'; rows: FreeAgent[] };

export function RecruitTab({
  gameId,
  gameName,
  myTeams,
  header,
}: {
  gameId: string | null;
  gameName: string | null;
  myTeams: MyMembership[];
  header: ReactElement;
}) {
  const t = useTheme();
  const s = useStyles();
  const myId = useUserId();
  const now = useNow(60_000);
  const playerName = usePlayerName();
  const [mode, setMode] = useState<Mode>('teams');
  const [rolePick, setRolePick] = useState<{ game: string | null; role: string | null }>({ game: null, role: null });
  const role = rolePick.game === gameId ? rolePick.role : null;
  const [busy, setBusy] = useState<string | null>(null);

  const onTeam = gameId ? teamForGame(myTeams, gameId) : null;
  const captainTeam = onTeam?.role === 'captain' ? onTeam.team : null;

  const me = useLoader(
    useCallback(async () => {
      if (!myId) return null;
      const [posts, applications, size, listings] = await Promise.all([
        fetchMyFreeAgentPosts(myId).catch(() => []),
        fetchMyApplications(myId).catch(() => []),
        captainTeam ? fetchTeamSize(captainTeam.id).catch(() => null) : Promise.resolve(null),
        captainTeam ? fetchTeamOpenings(captainTeam.id).catch(() => []) : Promise.resolve([]),
      ]);
      return { posts, applications, size, listings };
    }, [myId, captainTeam]),
    `recruit-me-${myId}-${captainTeam?.id ?? ''}`,
  );

  const board = useLoader(
    useCallback(async (): Promise<Board> => {
      if (!gameId) return { mode, rows: [] } as Board;
      return mode === 'teams'
        ? { mode, rows: await fetchOpenings(gameId, role, null) }
        : { mode, rows: await fetchFreeAgents(gameId, role, null) };
    }, [gameId, mode, role]),
    `recruit-${gameId}-${mode}-${role}`,
  );

  const roleOptions = useMemo(() => playerRoleOptions(gameId).filter((r) => r.value !== 'any'), [gameId]);
  const myPost = me.data?.posts.find((p) => p.game_id === gameId && p.status === 'open' && new Date(p.expires_at).getTime() > now) ?? null;
  const myApps = (me.data?.applications ?? []).filter((a) => a.team?.game_id === gameId);
  const teamsWithSize = useMemo(
    () => myTeams.map((m) => (captainTeam && m.team.id === captainTeam.id ? { ...m, members: me.data?.size ?? undefined } : m)),
    [myTeams, captainTeam, me.data?.size],
  );

  const invite = async (agent: FreeAgent, teamId: string) => {
    setBusy(agent.profile.id);
    try {
      await inviteToTeam(teamId, agent.profile.id);
      await board.reload();
    } catch (e) {
      Alert.alert("Couldn't invite", errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  // ── Where I stand (the one card on this screen) ──
  const youCard = (() => {
    if (!gameId || !me.data) return null;
    if (captainTeam) {
      const size = me.data.size ?? 0;
      const listings = me.data.listings;
      const problem = postOpeningProblem(size, listings);
      return (
        <Card style={s.card}>
          <Text variant="strong">{`${captainTeam.name} [${captainTeam.tag}]`}</Text>
          <Text variant="caption">
            {[rosterLine(size), listings.length > 0 ? `${listings.length} open listing${listings.length === 1 ? '' : 's'}` : 'No listings yet'].join(' · ')}
          </Text>
          <View style={s.cardActions}>
            <Button
              title="Post an opening"
              icon="add"
              size="sm"
              style={{ flex: 1 }}
              disabled={!!problem}
              onPress={() => router.push({ pathname: '/teams/recruit', params: { team: captainTeam.id } })}
            />
            <Button title="Manage team" size="sm" variant="secondary" style={{ flex: 1 }} onPress={() => router.push({ pathname: '/teams/[id]', params: { id: captainTeam.id } })} />
          </View>
          {problem ? <Text variant="caption" style={{ marginTop: spacing.xs }}>{problem}</Text> : null}
        </Card>
      );
    }
    if (onTeam) {
      return (
        <Card style={s.card}>
          <Text variant="strong">{`You're on ${onTeam.team.name} [${onTeam.team.tag}]`}</Text>
          <Text variant="caption">{`One team per game: leave it on the team page to join another${gameName ? ` ${gameName}` : ''} team.`}</Text>
          <Button
            title="Open team"
            size="sm"
            variant="secondary"
            style={{ marginTop: spacing.md }}
            onPress={() => router.push({ pathname: '/teams/[id]', params: { id: onTeam.team.id } })}
          />
        </Card>
      );
    }
    const appsLine = myApps.length > 0 ? `You've applied to ${myApps.length} team${myApps.length === 1 ? '' : 's'}.` : null;
    if (myPost) {
      return (
        <Card style={s.card}>
          <Text variant="strong">{"You're listed as looking for a team"}</Text>
          <Text variant="caption">{[rolesLine(myPost.roles), listingEndsIn(myPost.expires_at, now), appsLine].filter(Boolean).join(' · ')}</Text>
          <View style={s.cardActions}>
            <Button title="Edit post" icon="create-outline" size="sm" variant="secondary" style={{ flex: 1 }} onPress={() => router.push({ pathname: '/scrims/lft', params: { game: gameId } })} />
            {myApps.length > 0 ? (
              <Button title="My applications" size="sm" variant="secondary" style={{ flex: 1 }} onPress={() => router.push('/teams')} />
            ) : null}
          </View>
        </Card>
      );
    }
    return (
      <Card style={s.card}>
        <Text variant="strong">{gameName ? `Looking for a ${gameName} team?` : 'Looking for a team?'}</Text>
        <Text variant="caption">{appsLine ?? 'List yourself so captains can invite you, or apply to a team below.'}</Text>
        <View style={s.cardActions}>
          <Button title="List myself" icon="megaphone-outline" size="sm" style={{ flex: 1 }} onPress={() => router.push({ pathname: '/scrims/lft', params: { game: gameId } })} />
          <Button title="Create a team" size="sm" variant="secondary" style={{ flex: 1 }} onPress={() => router.push('/teams/new')} />
        </View>
      </Card>
    );
  })();

  const listHeader = (
    <View style={s.header}>
      {header}
      {youCard}
      <SegmentedControl value={mode} options={MODES} onChange={setMode} accessibilityLabel="Recruit view" style={{ marginTop: spacing.lg }} />
      {roleOptions.length > 0 ? (
        <View style={{ marginTop: spacing.md }}>
          <SelectField
            label="Role"
            options={roleOptions}
            value={role}
            onChange={(v) => setRolePick({ game: gameId, role: v })}
            allLabel="Any role"
          />
        </View>
      ) : null}
    </View>
  );

  const rows = board.data && board.data.mode === mode ? board.data.rows : [];
  const empty = !gameId ? (
    <EmptyState icon="people-outline" title="Pick a game" message="Recruiting is per game. Choose one above." />
  ) : board.loading || (board.data && board.data.mode !== mode) ? (
    <LoadingState label="Loading…" />
  ) : board.error ? (
    <ErrorState message={board.error} onRetry={() => void board.reload()} />
  ) : mode === 'teams' ? (
    <EmptyState
      icon="people-outline"
      title="No teams recruiting yet"
      message={captainTeam ? 'Post an opening and players can apply to your team.' : 'List yourself and captains can invite you.'}
    />
  ) : (
    <EmptyState
      icon="person-outline"
      title="Nobody's listed yet"
      message={captainTeam ? 'Post an opening so players can apply to your team.' : 'Be the first: list yourself so captains can find you.'}
    />
  );

  return (
    <FlatList<BoardOpening | FreeAgent>
      data={rows}
      keyExtractor={(r) => ('team' in r ? r.id : `${r.profile.id}-${r.game_id}`)}
      ListHeaderComponent={listHeader}
      contentContainerStyle={s.list}
      initialNumToRender={10}
      windowSize={7}
      refreshControl={
        <RefreshControl
          refreshing={board.refreshing}
          onRefresh={() => {
            void board.refresh();
            void me.refresh();
          }}
          tintColor={t.colors.primary}
        />
      }
      ListEmptyComponent={<View style={{ minHeight: 220 }}>{empty}</View>}
      renderItem={({ item }) =>
        'team' in item ? (
          <OpeningRow
            opening={item}
            state={applyState(item, myTeams)}
            gameName={gameName}
            now={now}
            onPress={() => router.push({ pathname: '/teams/[id]', params: { id: item.team.id } })}
            onApply={() => router.push({ pathname: '/teams/apply', params: { opening: item.id } })}
          />
        ) : (
          <FreeAgentRow
            agent={item}
            state={inviteState(item, teamsWithSize)}
            name={playerName(item.profile)}
            now={now}
            busy={busy === item.profile.id}
            onPress={() => router.push({ pathname: '/user/[id]', params: { id: item.profile.id } })}
            onInvite={(teamId) => void invite(item, teamId)}
            onEdit={() => router.push({ pathname: '/scrims/lft', params: { game: item.game_id } })}
          />
        )
      }
    />
  );
}

const useStyles = makeStyles(() =>
  StyleSheet.create({
    list: { paddingBottom: 96 },
    header: { paddingHorizontal: spacing.lg, paddingTop: spacing.lg, paddingBottom: spacing.sm },
    card: { marginTop: spacing.md, gap: 2 },
    cardActions: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.md },
  }),
);
