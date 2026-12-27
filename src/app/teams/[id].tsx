import { errorMessage } from '../../lib/supabase';
import { Ionicons } from '@expo/vector-icons';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { Alert } from '../../lib/dialog';
import { Avatar, Button, Card, EmptyState, ErrorState, LoadingState, Screen, Stat, Text } from '../../components/ui';
import { useFriends } from '../../features/friends/hooks';
import { useGames } from '../../features/games/useGames';
import {
  fetchLadder,
  fetchMyInviteForTeam,
  fetchMyTeams,
  fetchTeam,
  fetchTeamInvites,
  fetchTeamMembers,
  fetchTeamScrims,
  fetchTeamStats,
  inviteToTeam,
  leaveTeam,
  removeTeamMember,
  respondTeamInvite,
  useLoader,
} from '../../features/scrims/api';
import { ScrimCard, TeamTag } from '../../features/scrims/components';
import { serversLine } from '../../features/scrims/servers';
import { applyState, leaveFirstText, listingEndsIn, playersNeeded, roleLabel, spotsLabel, teamForGame } from '../../features/scrims/recruit';
import {
  bumpTeamOpening,
  closeTeamOpening,
  fetchMyApplications,
  fetchPlayersOnTeams,
  fetchTeamApplications,
  fetchTeamOpenings,
  respondApplication,
} from '../../features/scrims/recruitApi';
import { timeAgo } from '../../features/clips/logic';
import { areaLabel, challengerTeams, LADDER, reliabilityLabel, ROLE_LABELS, SCRIM_RULES } from '../../features/scrims/logic';
import { useMyStatus } from '../../features/moderation/useMyStatus';
import { useNow } from '../../lib/hooks';
import { useUserId } from '../../providers/AuthProvider';
import { isHiddenPlayer } from '../../lib/players';
import { usePlayerName } from '../../lib/safety';
import { makeStyles, spacing, useTheme } from '../../theme';

export default function TeamScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const t = useTheme();
  const playerLabel = usePlayerName();
  const s = useStyles();
  const myId = useUserId();
  const now = useNow(60_000);
  const { byId } = useGames();
  const { friends } = useFriends();
  const { banned } = useMyStatus();
  const [busy, setBusy] = useState<string | null>(null);
  const [showInvite, setShowInvite] = useState(false);

  const data = useLoader(
    useCallback(async () => {
      const team = await fetchTeam(String(id));
      if (!team) return null;
      const [members, stats, scrims, invites, myInvite, myTeams, ladder, openings, myApps] = await Promise.all([
        fetchTeamMembers(team.id),
        fetchTeamStats(team.id).catch(() => null),
        fetchTeamScrims(team.id).catch(() => []),
        fetchTeamInvites(team.id).catch(() => []),
        myId ? fetchMyInviteForTeam(myId, team.id).catch(() => null) : Promise.resolve(null),
        myId ? fetchMyTeams(myId).catch(() => []) : Promise.resolve([]),
        fetchLadder(team.game_id, null, LADDER.days).catch(() => []),
        fetchTeamOpenings(team.id).catch(() => []),
        myId ? fetchMyApplications(myId).catch(() => []) : Promise.resolve([]),
      ]);
      const ladderRow = ladder.find((r) => r.team_id === team.id) ?? null;
      // Applications: captain only (the RPC refuses everyone else).
      const applications = myId && team.captain_id === myId ? await fetchTeamApplications(team.id).catch(() => []) : [];
      const myApplication = myApps.find((a) => a.team_id === team.id) ?? null;
      return { team, members, stats, scrims, invites, myInvite, myTeams, ladderRow, openings, applications, myApplication };
    }, [id, myId]),
    `team-${id}-${myId}`,
  );

  const d = data.data;
  const me = d?.members.find((m) => m.profile_id === myId) ?? null;
  const isCaptain = me?.role === 'captain';
  const memberIds = useMemo(() => new Set((d?.members ?? []).map((m) => m.profile_id)), [d?.members]);
  const invitedIds = useMemo(() => new Set((d?.invites ?? []).map((i) => i.profile_id)), [d?.invites]);
  const invitable = friends.filter((f) => !memberIds.has(f.profile.id) && !isHiddenPlayer(f.profile));
  const invitableKey = invitable.map((f) => f.profile.id).join(',');
  const teamGame = d?.team.game_id ?? null;
  // Friends already on a team for this game get "On a team" instead of Invite (reloads with the key).
  const onTeams = useLoader(
    () => (showInvite && teamGame ? fetchPlayersOnTeams(teamGame, invitableKey ? invitableKey.split(',') : []) : Promise.resolve(new Set<string>())),
    `team-friends-on-teams-${id}-${showInvite}-${teamGame}-${invitableKey}`,
  );

  const act = async (key: string, fn: () => Promise<unknown>, failTitle: string, after?: () => void) => {
    setBusy(key);
    try {
      await fn();
      if (after) after();
      else await data.reload();
    } catch (e) {
      Alert.alert(failTitle, errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  if (data.loading) {
    return (
      <Screen edges={[]}>
        <Stack.Screen options={{ title: 'Team' }} />
        <LoadingState />
      </Screen>
    );
  }
  if (data.error && !d) {
    return (
      <Screen edges={[]}>
        <Stack.Screen options={{ title: 'Team' }} />
        <ErrorState message={data.error} onRetry={() => void data.reload()} />
      </Screen>
    );
  }
  if (!d) {
    return (
      <Screen edges={[]}>
        <Stack.Screen options={{ title: 'Team' }} />
        <EmptyState icon="shield-half-outline" title="Team not found" message="It may have been disbanded." />
      </Screen>
    );
  }

  const { team, members, stats, ladderRow } = d;
  const rosterFull = members.length >= SCRIM_RULES.maxRoster;
  const canScrim = members.length >= SCRIM_RULES.minRoster;
  // I captain another team in the same game: I can challenge this one directly.
  // (0044: a team needs 5 players to take challenges, so short teams show no Challenge button.)
  const canChallenge = !me && canScrim && challengerTeams(d.myTeams.filter((m) => m.role === 'captain').map((m) => m.team), team).length > 0;
  const gameName = byId(team.game_id)?.name ?? null;
  // One team per game: on another team for this game, no Join / Apply here, only "leave first".
  const otherTeam = me ? null : teamForGame(d.myTeams, team.game_id, team.id);
  const need = playersNeeded(members.length);
  const ladderLine = ladderRow
    ? `Ladder #${ladderRow.rank} · ${ladderRow.points} pts${ladderRow.qualified ? ' · qualifies' : ''} (last ${LADDER.days} days)`
    : `Not on the ladder yet: play a scrim to get ranked.`;

  const confirmLeave = () =>
    Alert.alert(
      isCaptain && members.length > 1 ? 'Leave and hand over captain?' : 'Leave team?',
      members.length === 1 ? "You're the last member, so the team will be deleted and its open scrims cancelled." : isCaptain ? 'The longest-serving member becomes captain.' : undefined,
      [
        { text: 'Stay', style: 'cancel' },
        { text: 'Leave', style: 'destructive', onPress: () => void act('leave', () => leaveTeam(team.id), "Couldn't leave the team", () => router.back()) },
      ],
    );

  return (
    <Screen padded={false} edges={[]}>
      <Stack.Screen options={{ title: `[${team.tag}]` }} />
      <ScrollView contentContainerStyle={s.content} refreshControl={<RefreshControl refreshing={data.refreshing} onRefresh={() => void data.refresh()} tintColor={t.colors.primary} />}>
        <View style={s.head}>
          <TeamTag team={team} size={72} highlight />
          <View style={{ flex: 1 }}>
            <Text variant="heading" asTyped accessibilityRole="header">
              {team.name}
            </Text>
            <Text variant="label">{[byId(team.game_id)?.name, areaLabel(team.region)].filter(Boolean).join(' · ')}</Text>
            {serversLine(team.servers) ? <Text variant="caption">{`Plays on ${serversLine(team.servers)}`}</Text> : null}
            <Text variant="caption" style={{ marginTop: 2 }} onPress={() => router.push({ pathname: '/scrims', params: { tab: 'ladder' } })}>
              {ladderLine}
            </Text>
          </View>
        </View>

        {isCaptain ? (
          <Button
            title="Edit team"
            icon="create-outline"
            variant="secondary"
            style={{ marginBottom: spacing.lg }}
            onPress={() => router.push({ pathname: '/teams/edit', params: { id: team.id } })}
          />
        ) : canChallenge ? (
          <Button
            title={`Challenge ${team.tag}`}
            icon="flash"
            style={{ marginBottom: spacing.lg }}
            disabled={banned}
            onPress={() => router.push({ pathname: '/scrims/new', params: { challenge: team.id } })}
          />
        ) : null}

        {!me && d.myInvite ? (
          <Card style={{ marginBottom: spacing.lg }}>
            <Text variant="strong">{`You're invited to join ${team.name}`}</Text>
            {otherTeam ? <Text variant="caption">{leaveFirstText(otherTeam.team.tag, gameName, 'join')}</Text> : null}
            <View style={{ flexDirection: 'row', gap: spacing.sm, marginTop: spacing.md }}>
              {otherTeam ? null : (
                <Button
                  title="Join team"
                  size="sm"
                  style={{ flex: 1 }}
                  disabled={banned}
                  loading={busy === 'join'}
                  onPress={() => void act('join', () => respondTeamInvite(String(d.myInvite?.id), true), "Couldn't join")}
                />
              )}
              <Button
                title="Decline"
                size="sm"
                variant="secondary"
                style={{ flex: 1 }}
                loading={busy === 'decline'}
                onPress={() => void act('decline', () => respondTeamInvite(String(d.myInvite?.id), false), "Couldn't decline")}
              />
            </View>
            {banned ? <Text variant="caption" style={{ marginTop: spacing.sm }}>{"Your account is paused, so you can't join right now."}</Text> : null}
          </Card>
        ) : null}

        <Card style={s.stats}>
          <View style={s.stat}>
            <Stat value={stats ? String(stats.played) : '–'} label="Played" />
          </View>
          <View style={s.stat}>
            <Stat value={stats ? `${stats.wins}–${stats.losses}` : '–'} label="W–L" />
          </View>
          <View style={s.stat}>
            <Stat value={stats?.reliability != null ? `${stats.reliability}%` : '–'} label="Reliable" highlight={(stats?.reliability ?? 0) >= 90} />
          </View>
          <View style={s.stat}>
            <Stat value={stats ? String(stats.no_shows) : '–'} label="No-shows" />
          </View>
        </Card>
        <Text variant="caption" style={{ marginTop: spacing.xs }}>
          {reliabilityLabel(stats?.reliability)} · no-shows and late cancels lower reliability.
        </Text>

        <View style={s.section}>
          <View style={s.sectionHead}>
            <Text variant="label" style={s.title} accessibilityRole="header">
              Roster {members.length}/{SCRIM_RULES.maxRoster}
            </Text>
            {!canScrim ? <Text variant="caption">{`Needs ${need} more to scrim`}</Text> : null}
          </View>
          {members.map((m) => {
            const hidden = isHiddenPlayer(m.profile);
            const name = playerLabel(m.profile);
            return (
              <View key={m.profile_id} style={s.member}>
                <Pressable
                  style={s.memberMain}
                  onPress={() => router.push({ pathname: '/user/[id]', params: { id: m.profile_id } })}
                  disabled={hidden}
                  accessibilityRole={hidden ? undefined : 'button'}
                  accessibilityLabel={`${name}, ${ROLE_LABELS[m.role]}`}
                >
                  <Avatar uri={m.profile?.avatar_url} name={name} size={40} highlight={m.role === 'captain'} icon={hidden ? 'person' : undefined} />
                  <View style={{ flex: 1 }}>
                    <Text variant="strong" numberOfLines={1}>
                      {name}
                      {m.profile_id === myId ? ' (you)' : ''}
                    </Text>
                    <Text variant="caption">{ROLE_LABELS[m.role]}</Text>
                  </View>
                </Pressable>
                {isCaptain && m.profile_id !== myId ? (
                  <Pressable
                    hitSlop={8}
                    accessibilityRole="button"
                    accessibilityLabel={`Remove ${name}`}
                    onPress={() =>
                      Alert.alert(`Remove ${name}?`, undefined, [
                        { text: 'Keep', style: 'cancel' },
                        { text: 'Remove', style: 'destructive', onPress: () => void act(`rm-${m.profile_id}`, () => removeTeamMember(team.id, m.profile_id), "Couldn't remove") },
                      ])
                    }
                    style={s.iconBtn}
                  >
                    <Ionicons name="person-remove-outline" size={20} color={t.colors.textMuted} />
                  </Pressable>
                ) : null}
              </View>
            );
          })}
        </View>

        {isCaptain && d.applications.length > 0 ? (
          <View style={s.section}>
            <Text variant="label" style={s.title} accessibilityRole="header">
              {`Applications (${d.applications.length})`}
            </Text>
            {d.applications.map((a) => {
              const name = playerLabel(a.profile);
              return (
                <View key={a.id} style={[s.member, { alignItems: 'flex-start' }]}>
                  <Pressable onPress={() => router.push({ pathname: '/user/[id]', params: { id: a.profile_id } })} accessibilityRole="button" accessibilityLabel={`Open ${name}'s profile`} style={{ paddingTop: spacing.xs }}>
                    <Avatar uri={a.profile.avatar_url} name={name} size={40} />
                  </Pressable>
                  <View style={{ flex: 1, paddingVertical: spacing.xs }}>
                    <Text variant="strong" numberOfLines={1}>{name}</Text>
                    <Text variant="caption">{`For ${a.role === 'any' ? 'any role' : roleLabel(a.role)} · ${timeAgo(a.created_at, now)}`}</Text>
                    {a.message ? <Text style={{ marginTop: spacing.xs }}>{`“${a.message}”`}</Text> : null}
                    <View style={{ flexDirection: 'row', gap: spacing.sm, marginTop: spacing.sm }}>
                      <Button
                        title="Accept"
                        size="sm"
                        variant="secondary"
                        style={{ flex: 1 }}
                        disabled={rosterFull}
                        loading={busy === `acc-${a.id}`}
                        onPress={() => void act(`acc-${a.id}`, () => respondApplication(a.id, true), "Couldn't accept")}
                      />
                      <Button
                        title="Decline"
                        size="sm"
                        variant="ghost"
                        style={{ flex: 1 }}
                        loading={busy === `dec-${a.id}`}
                        onPress={() => void act(`dec-${a.id}`, () => respondApplication(a.id, false), "Couldn't decline")}
                      />
                    </View>
                  </View>
                </View>
              );
            })}
            {rosterFull ? <Text variant="caption" style={{ marginTop: spacing.xs }}>Roster is full. Remove a player to accept someone.</Text> : null}
          </View>
        ) : null}

        {isCaptain || d.openings.length > 0 ? (
          <View style={s.section}>
            <Text variant="label" style={s.title} accessibilityRole="header">
              Openings
            </Text>
            {d.openings.length === 0 ? (
              <Text muted>
                {need > 0 ? `Short ${need} player${need === 1 ? '' : 's'}? Post an opening and players can apply.` : 'Need a sub or a new player? Post an opening.'}
              </Text>
            ) : null}
            {d.openings.map((o) => {
              const left = Math.max(0, o.spots - o.filled);
              const state = applyState({ team: { id: team.id, game_id: team.game_id }, my_status: d.myApplication?.status ?? null }, d.myTeams.map((m) => ({ role: m.role, team: m.team })));
              return (
                <View key={o.id} style={s.member}>
                  <View style={{ flex: 1, paddingVertical: spacing.xs }}>
                    <Text variant="strong">{`Needs ${o.role === 'any' ? 'any role' : roleLabel(o.role)} · ${spotsLabel(left)}`}</Text>
                    <Text variant="caption">
                      {[o.mic ? 'Mic needed' : null, o.filled > 0 ? `${o.filled} filled` : null, listingEndsIn(o.expires_at, now)].filter(Boolean).join(' · ')}
                    </Text>
                    {o.note ? <Text variant="caption" numberOfLines={3}>{`“${o.note}”`}</Text> : null}
                    {!isCaptain && state.kind === 'apply' ? (
                      <Button
                        title="Apply"
                        icon="paper-plane-outline"
                        size="sm"
                        variant="secondary"
                        style={{ alignSelf: 'flex-start', marginTop: spacing.sm }}
                        disabled={banned}
                        onPress={() => router.push({ pathname: '/teams/apply', params: { opening: o.id } })}
                      />
                    ) : !isCaptain && state.kind === 'pending' ? (
                      <Text variant="caption" style={{ marginTop: spacing.xs, fontFamily: t.fonts.bodyBold }}>Applied · waiting for the captain</Text>
                    ) : !isCaptain && state.kind === 'on_team' ? (
                      <Text variant="caption" style={{ marginTop: spacing.xs }}>{leaveFirstText(state.tag, gameName, 'apply')}</Text>
                    ) : null}
                  </View>
                  {isCaptain ? (
                    <>
                      <Pressable
                        hitSlop={4}
                        accessibilityRole="button"
                        accessibilityLabel="Bump to the top"
                        onPress={() => void act(`bump-${o.id}`, () => bumpTeamOpening(o.id), "Couldn't bump")}
                        style={s.iconBtn}
                      >
                        <Ionicons name="arrow-up-circle-outline" size={22} color={t.colors.textMuted} />
                      </Pressable>
                      <Pressable
                        hitSlop={4}
                        accessibilityRole="button"
                        accessibilityLabel="Close this opening"
                        onPress={() =>
                          Alert.alert('Close this opening?', 'Players who applied are told it closed.', [
                            { text: 'Keep it', style: 'cancel' },
                            { text: 'Close', style: 'destructive', onPress: () => void act(`close-${o.id}`, () => closeTeamOpening(o.id), "Couldn't close") },
                          ])
                        }
                        style={s.iconBtn}
                      >
                        <Ionicons name="close-circle-outline" size={22} color={t.colors.textMuted} />
                      </Pressable>
                    </>
                  ) : null}
                </View>
              );
            })}
            {isCaptain && !rosterFull ? (
              <Button
                title="Post an opening"
                icon="megaphone-outline"
                variant={need > 0 ? 'primary' : 'secondary'}
                style={{ marginTop: spacing.md }}
                disabled={banned}
                onPress={() => router.push({ pathname: '/teams/recruit', params: { team: team.id } })}
              />
            ) : null}
          </View>
        ) : null}

        {isCaptain ? (
          <View style={s.section}>
            <Button
              title={showInvite ? 'Hide friends' : 'Invite friends'}
              icon="person-add"
              // While short of players, "Post an opening" is the main button; this one steps back.
              variant={showInvite || need > 0 ? 'secondary' : 'primary'}
              disabled={rosterFull || banned}
              onPress={() => setShowInvite((v) => !v)}
            />
            {rosterFull ? <Text variant="caption" style={{ marginTop: spacing.xs }}>Roster is full.</Text> : null}
            {showInvite && !rosterFull ? (
              <View style={{ marginTop: spacing.md }}>
                {invitable.length === 0 ? (
                  <Text muted>Add friends first (Profile → Friends), then invite them here.</Text>
                ) : (
                  invitable.map((f) => {
                    const invited = invitedIds.has(f.profile.id);
                    const taken = onTeams.data?.has(f.profile.id) ?? false;
                    return (
                      <View key={f.profile.id} style={s.member}>
                        <View style={s.memberMain}>
                          <Avatar uri={f.profile.avatar_url} name={playerLabel(f.profile)} size={36} />
                          <Text style={{ flex: 1 }} numberOfLines={1}>
                            {playerLabel(f.profile)}
                          </Text>
                        </View>
                        {taken ? (
                          <Text variant="caption">On a team</Text>
                        ) : (
                          <Button
                            title={invited ? 'Invited' : 'Invite'}
                            size="sm"
                            variant={invited ? 'ghost' : 'secondary'}
                            disabled={invited}
                            loading={busy === `inv-${f.profile.id}`}
                            onPress={() => void act(`inv-${f.profile.id}`, () => inviteToTeam(team.id, f.profile.id), "Couldn't invite")}
                          />
                        )}
                      </View>
                    );
                  })
                )}
              </View>
            ) : null}
          </View>
        ) : null}

        <View style={s.section}>
          <Text variant="label" style={s.title} accessibilityRole="header">
            Recent scrims
          </Text>
          {d.scrims.length === 0 ? <Text muted>No scrims yet.</Text> : null}
          {d.scrims.map((x) => (
            <ScrimCard key={x.id} scrim={x} now={now} onPress={() => router.push({ pathname: '/scrims/[id]', params: { id: x.id } })} />
          ))}
          {isCaptain && canScrim ? <Button title="Post a scrim" icon="flag" style={{ marginTop: spacing.sm }} onPress={() => router.push('/scrims/new')} /> : null}
        </View>

        {me ? <Button title="Leave team" variant="ghost" icon="exit-outline" loading={busy === 'leave'} onPress={confirmLeave} style={{ marginTop: spacing.lg }} /> : null}
      </ScrollView>
    </Screen>
  );
}

const useStyles = makeStyles((t) =>
  StyleSheet.create({
    content: { padding: spacing.lg, paddingBottom: spacing.xxl },
    head: { flexDirection: 'row', alignItems: 'center', gap: spacing.lg, marginBottom: spacing.lg },
    stats: { flexDirection: 'row', gap: spacing.sm },
    stat: { flex: 1 },
    section: { marginTop: spacing.xl },
    sectionHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' },
    title: { fontFamily: t.fonts.heading, letterSpacing: 2, textTransform: 'uppercase', marginBottom: spacing.sm },
    member: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.sm, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: t.colors.border },
    memberMain: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 44 },
    iconBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  }),
);
