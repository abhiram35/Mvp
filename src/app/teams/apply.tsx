// Apply to a team's opening: the listing, an optional message, Send. One team per game: if I'm
// already on a team for this game there is no Send, only "Leave your team first".
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Alert } from '../../lib/dialog';
import { Button, EmptyState, ErrorState, LoadingState, Screen, Text, TextField } from '../../components/ui';
import { useGames } from '../../features/games/useGames';
import { useMyStatus } from '../../features/moderation/useMyStatus';
import { fetchMyTeams, useLoader } from '../../features/scrims/api';
import { TeamTag } from '../../features/scrims/components';
import { areaLabel } from '../../features/scrims/logic';
import { leaveFirstText, RECRUIT, roleLabel, spotsLabel, teamForGame } from '../../features/scrims/recruit';
import { applyToOpening, fetchMyApplications, fetchOpening, fetchTeamSize } from '../../features/scrims/recruitApi';
import { serversLine } from '../../features/scrims/servers';
import { useNow } from '../../lib/hooks';
import { errorMessage } from '../../lib/supabase';
import { useUserId } from '../../providers/AuthProvider';
import { makeStyles, spacing, useDesign, useTheme } from '../../theme';

export default function ApplyScreen() {
  const { opening: openingId } = useLocalSearchParams<{ opening: string }>();
  const t = useTheme();
  const d = useDesign();
  const s = useStyles();
  const myId = useUserId();
  const { byId } = useGames();
  const { banned } = useMyStatus();
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const now = useNow(60_000);

  const data = useLoader(
    useCallback(async () => {
      const opening = await fetchOpening(String(openingId));
      if (!opening || !opening.team) return null;
      const [size, myTeams, myApps] = await Promise.all([
        fetchTeamSize(opening.team.id),
        myId ? fetchMyTeams(myId) : Promise.resolve([]),
        myId ? fetchMyApplications(myId).catch(() => []) : Promise.resolve([]),
      ]);
      return { opening, team: opening.team, size, myTeams, applied: myApps.some((a) => a.team_id === opening.team?.id) };
    }, [openingId, myId]),
    `apply-${openingId}-${myId}`,
  );

  if (data.loading) {
    return (
      <Screen edges={[]}>
        <Stack.Screen options={{ title: 'Apply' }} />
        <LoadingState />
      </Screen>
    );
  }
  if (data.error && !data.data) {
    return (
      <Screen edges={[]}>
        <Stack.Screen options={{ title: 'Apply' }} />
        <ErrorState message={data.error} onRetry={() => void data.reload()} />
      </Screen>
    );
  }
  const v = data.data;
  const live = v && v.opening.status === 'open' && new Date(v.opening.expires_at).getTime() > now;
  if (!v || !live) {
    return (
      <Screen edges={[]}>
        <Stack.Screen options={{ title: 'Apply' }} />
        <EmptyState icon="people-outline" title="This listing has closed" message="The team filled it or took it down. Other teams are still recruiting." />
      </Screen>
    );
  }

  const { opening, team, size } = v;
  const game = byId(team.game_id)?.name ?? null;
  const onTeam = teamForGame(v.myTeams, team.game_id);
  const isMember = onTeam?.team.id === team.id;
  const need = [opening.role === 'any' ? 'Any role' : roleLabel(opening.role), spotsLabel(Math.max(1, opening.spots - opening.filled)), opening.mic ? 'Mic needed' : null]
    .filter(Boolean)
    .join(' · ');

  const send = async () => {
    setBusy(true);
    try {
      await applyToOpening(opening.id, message);
      Alert.alert('Application sent', `${team.name}'s captain will accept or decline. You'll get a notification either way.`, [
        { text: 'OK', onPress: () => router.back() },
      ]);
    } catch (e) {
      Alert.alert("Couldn't apply", errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen scroll edges={[]}>
      <Stack.Screen options={{ title: `Apply to [${team.tag}]` }} />
      <View style={s.head}>
        <TeamTag team={team} size={56} />
        <View style={{ flex: 1 }}>
          <Text variant="strong">{team.name}</Text>
          <Text variant="caption">{[game, `${size} player${size === 1 ? '' : 's'}`, serversLine(team.servers) ?? areaLabel(team.region)].filter(Boolean).join(' · ')}</Text>
        </View>
      </View>
      <Text variant="label" style={{ color: d.primaryText, fontFamily: t.fonts.bodyBold }}>{`Needs ${need}`}</Text>
      {opening.note ? <Text style={{ marginTop: spacing.xs }}>{`“${opening.note}”`}</Text> : null}
      <Button
        title="See the team"
        variant="ghost"
        size="sm"
        style={{ alignSelf: 'flex-start', marginTop: spacing.sm, marginBottom: spacing.lg }}
        onPress={() => router.push({ pathname: '/teams/[id]', params: { id: team.id } })}
      />

      {isMember ? (
        <Text muted>{"You're on this team already."}</Text>
      ) : onTeam ? (
        <Text muted>{leaveFirstText(onTeam.team.tag, game, 'apply')}</Text>
      ) : v.applied ? (
        <Text muted>{"You've applied to this team. The captain will answer soon; you can withdraw from My teams."}</Text>
      ) : (
        <>
          <TextField
            label="Message to the captain (optional)"
            value={message}
            onChangeText={setMessage}
            maxLength={RECRUIT.noteMax}
            multiline
            placeholder="Your rank, roles or agents, when you play"
            hint={`${message.trim().length}/${RECRUIT.noteMax}`}
          />
          <Button title="Send application" icon="paper-plane-outline" onPress={() => void send()} loading={busy} disabled={banned} />
          <Text variant="caption" style={{ marginTop: spacing.sm, textAlign: 'center' }}>
            {banned
              ? "Your account is paused, so you can't apply right now."
              : `You can have ${RECRUIT.maxApplications} applications open per game. Joining a team closes the others.`}
          </Text>
        </>
      )}
    </Screen>
  );
}

const useStyles = makeStyles(() =>
  StyleSheet.create({
    head: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, marginBottom: spacing.md },
  }),
);
