import { errorMessage } from '../../lib/supabase';
import { router, Stack } from 'expo-router';
import { useCallback, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { Alert } from '../../lib/dialog';
import { Button, Card, EmptyState, ErrorState, LoadingState, Screen, Text } from '../../components/ui';
import { useGames } from '../../features/games/useGames';
import { fetchMyInvites, fetchMyTeams, respondTeamInvite, useLoader } from '../../features/scrims/api';
import { TeamTag } from '../../features/scrims/components';
import { areaLabel, ROLE_LABELS } from '../../features/scrims/logic';
import { APPLICATION_LABELS, leaveFirstText, roleLabel, teamForGame } from '../../features/scrims/recruit';
import { fetchMyApplications, withdrawApplication } from '../../features/scrims/recruitApi';
import { useUserId } from '../../providers/AuthProvider';
import { makeStyles, spacing, useTheme } from '../../theme';

export default function MyTeamsScreen() {
  const t = useTheme();
  const s = useStyles();
  const myId = useUserId();
  const { byId } = useGames();
  const [busy, setBusy] = useState<string | null>(null);
  const data = useLoader(
    useCallback(async () => {
      if (!myId) return { teams: [], invites: [], applications: [] };
      const [teams, invites, applications] = await Promise.all([fetchMyTeams(myId), fetchMyInvites(myId), fetchMyApplications(myId).catch(() => [])]);
      return { teams, invites, applications };
    }, [myId]),
    `teams-${myId}`,
  );

  const withdraw = async (applicationId: string) => {
    setBusy(applicationId);
    try {
      await withdrawApplication(applicationId);
      await data.reload();
    } catch (e) {
      Alert.alert("Couldn't withdraw", errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  const respond = async (inviteId: string, accept: boolean, teamId: string) => {
    setBusy(inviteId);
    try {
      await respondTeamInvite(inviteId, accept);
      await data.reload();
      if (accept) router.push({ pathname: '/teams/[id]', params: { id: teamId } });
    } catch (e) {
      Alert.alert("Couldn't answer the invite", errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  if (data.loading) {
    return (
      <Screen edges={[]}>
        <Stack.Screen options={{ title: 'My teams' }} />
        <LoadingState />
      </Screen>
    );
  }
  if (data.error && !data.data) {
    return (
      <Screen edges={[]}>
        <Stack.Screen options={{ title: 'My teams' }} />
        <ErrorState message={data.error} onRetry={() => void data.reload()} />
      </Screen>
    );
  }
  const teams = data.data?.teams ?? [];
  const invites = data.data?.invites ?? [];
  const applications = data.data?.applications ?? [];

  return (
    <Screen padded={false} edges={[]}>
      <Stack.Screen options={{ title: 'My teams' }} />
      <ScrollView contentContainerStyle={s.content} refreshControl={<RefreshControl refreshing={data.refreshing} onRefresh={() => void data.refresh()} tintColor={t.colors.primary} />}>
        {invites.length > 0 ? (
          <View style={s.section}>
            <Text variant="label" style={s.title} accessibilityRole="header">
              Invites
            </Text>
            {invites.map((inv) => (
              <Card key={inv.id} style={s.card}>
                <View style={s.row}>
                  <TeamTag team={inv.team} />
                  <View style={{ flex: 1 }}>
                    <Text variant="strong">{inv.team ? `${inv.team.name} [${inv.team.tag}]` : 'A team'}</Text>
                    <Text variant="caption">
                      {[byId(inv.team?.game_id ?? null)?.name, inv.team ? areaLabel(inv.team.region) : null].filter(Boolean).join(' · ')}
                    </Text>
                  </View>
                </View>
                {(() => {
                  // One team per game: on a team for this game already → no Join, only Decline.
                  const other = inv.team ? teamForGame(teams, inv.team.game_id, inv.team.id) : null;
                  return (
                    <>
                      {other ? <Text variant="caption" style={{ marginTop: spacing.sm }}>{leaveFirstText(other.team.tag, byId(other.team.game_id)?.name, 'join')}</Text> : null}
                      <View style={s.btnRow}>
                        {other ? null : <Button title="Join" size="sm" style={{ flex: 1 }} loading={busy === inv.id} onPress={() => void respond(inv.id, true, inv.team_id)} />}
                        <Button title="Decline" size="sm" variant="secondary" style={{ flex: 1 }} disabled={busy === inv.id} onPress={() => void respond(inv.id, false, inv.team_id)} />
                      </View>
                    </>
                  );
                })()}
              </Card>
            ))}
          </View>
        ) : null}

        {applications.length > 0 ? (
          <View style={s.section}>
            <Text variant="label" style={s.title} accessibilityRole="header">
              Your applications
            </Text>
            {applications.map((a) => (
              <View key={a.id} style={s.appRow}>
                <TeamTag team={a.team} size={40} />
                <View style={{ flex: 1 }}>
                  <Text variant="strong" numberOfLines={1} onPress={() => a.team && router.push({ pathname: '/teams/[id]', params: { id: a.team.id } })}>
                    {a.team ? `${a.team.name} [${a.team.tag}]` : 'A team'}
                  </Text>
                  <Text variant="caption">
                    {[byId(a.team?.game_id ?? null)?.name, a.opening ? `For ${a.opening.role === 'any' ? 'any role' : roleLabel(a.opening.role)}` : null, APPLICATION_LABELS[a.status]]
                      .filter(Boolean)
                      .join(' · ')}
                  </Text>
                </View>
                <Button title="Withdraw" size="sm" variant="ghost" loading={busy === a.id} onPress={() => void withdraw(a.id)} />
              </View>
            ))}
          </View>
        ) : null}

        <View style={s.section}>
          <Text variant="label" style={s.title} accessibilityRole="header">
            Your teams
          </Text>
          {teams.length === 0 ? (
            <View style={{ minHeight: 220 }}>
              <EmptyState icon="shield-half-outline" title="No team yet" message="Create a team for VALORANT or CS2 and invite your friends, or find one under Scrims → Recruit. You can be on one team per game."
                action={<Button title="Create a team" icon="add" onPress={() => router.push('/teams/new')} />}
              />
            </View>
          ) : (
            teams.map((m) => (
              <Card
                key={m.team.id}
                style={s.card}
                onPress={() => router.push({ pathname: '/teams/[id]', params: { id: m.team.id } })}
                accessibilityLabel={`${m.team.name}, ${ROLE_LABELS[m.role]}`}
              >
                <View style={s.row}>
                  <TeamTag team={m.team} highlight={m.role === 'captain'} />
                  <View style={{ flex: 1 }}>
                    <Text variant="strong">{`${m.team.name} [${m.team.tag}]`}</Text>
                    <Text variant="caption">{[byId(m.team.game_id)?.name, areaLabel(m.team.region), ROLE_LABELS[m.role]].filter(Boolean).join(' · ')}</Text>
                  </View>
                </View>
              </Card>
            ))
          )}
        </View>

        <Button title="Create a team" icon="add" onPress={() => router.push('/teams/new')} />
        <Button title="Find a team or players" variant="secondary" icon="people-outline" style={{ marginTop: spacing.sm }} onPress={() => router.push({ pathname: '/scrims', params: { tab: 'recruit' } })} />
        <Button title="Scrim board" variant="ghost" icon="flag-outline" style={{ marginTop: spacing.sm }} onPress={() => router.push('/scrims')} />
      </ScrollView>
    </Screen>
  );
}

const useStyles = makeStyles((t) =>
  StyleSheet.create({
    content: { padding: spacing.lg, paddingBottom: spacing.xxl },
    section: { marginBottom: spacing.xl },
    title: { fontFamily: t.fonts.heading, letterSpacing: 2, textTransform: 'uppercase', marginBottom: spacing.sm },
    card: { marginBottom: spacing.sm },
    row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
    btnRow: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.md },
    appRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 56, paddingVertical: spacing.sm, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: t.colors.border },
  }),
);
