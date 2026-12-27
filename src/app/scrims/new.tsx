import { errorMessage } from '../../lib/supabase';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { StyleSheet, Switch, View } from 'react-native';
import { Alert } from '../../lib/dialog';
import { Button, Chip, ChipRow, EmptyState, LoadingState, Screen, SelectField, Text, TextField } from '../../components/ui';
import { defaultServers, serverOptions } from '../../features/scrims/servers';
import { useGames } from '../../features/games/useGames';
import { HorizontalChips } from '../../features/lfg/HorizontalChips';
import { DISCORD_LINK_MAX, validateDiscordInvite, withDiscordInvite } from '../../features/party/discord';
import { challengeTeam, fetchMyTeams, fetchTeam, postScrim, setScrimServer, setScrimStreaming, useLoader } from '../../features/scrims/api';
import { alertScrimError } from '../../features/scrims/scrimErrors';
import { teamLabel } from '../../features/scrims/components';
import {
  buildScheduledAt,
  defaultSlot,
  dayOptions,
  FORMAT_LABELS,
  FORMATS,
  formatScrimTime,
  challengerTeams,
  scheduleProblem,
  SCRIM_RULES,
} from '../../features/scrims/logic';
import type { ScrimFormat } from '../../features/scrims/types';
import { useMyStatus } from '../../features/moderation/useMyStatus';
import { useUserId } from '../../providers/AuthProvider';
import { makeStyles, spacing, useTheme } from '../../theme';

const HOURS = Array.from({ length: 24 }, (_, h) => ({ value: String(h), label: `${String(h).padStart(2, '0')}:00` }));
const MINUTES = ['0', '15', '30', '45'].map((m) => ({ value: m, label: `:${m.padStart(2, '0')}` }));


export default function PostScrimScreen() {
  const t = useTheme();
  const s = useStyles();
  const myId = useUserId();
  const { byId } = useGames();
  const { banned } = useMyStatus();
  // ?challenge=<team id>: challenge that team directly (only they can take the slot).
  const { challenge: challengeId } = useLocalSearchParams<{ challenge?: string }>();
  const teams = useLoader(
    useCallback(async () => {
      const [mine, target] = await Promise.all([
        myId ? fetchMyTeams(myId) : Promise.resolve([]),
        challengeId ? fetchTeam(String(challengeId)).catch(() => null) : Promise.resolve(null),
      ]);
      return { mine, target };
    }, [myId, challengeId]),
    `teams-${myId}-${challengeId ?? ''}`,
  );
  const target = teams.data?.target ?? null;
  const captained = useMemo(() => {
    const all = (teams.data?.mine ?? []).filter((m) => m.role === 'captain').map((m) => m.team);
    return target ? challengerTeams(all, target) : all;
  }, [teams.data, target]);
  const screenTitle = challengeId ? 'Challenge a team' : 'Post a scrim';

  const [now] = useState(() => Date.now());
  const days = useMemo(() => dayOptions(now), [now]);
  const initial = useMemo(() => {
    const d = defaultSlot(now);
    return { offset: Math.min(d.offset, days.length - 1), hour: d.hour };
  }, [now, days.length]);

  const [teamId, setTeamId] = useState<string | null>(null);
  const [offset, setOffset] = useState(initial.offset);
  const [hour, setHour] = useState(initial.hour);
  const [minute, setMinute] = useState(0);
  const [format, setFormat] = useState<ScrimFormat>('bo3');
  const [rankMin, setRankMin] = useState<string | null>(null);
  const [rankMax, setRankMax] = useState<string | null>(null);
  const [notes, setNotes] = useState('');
  const [discord, setDiscord] = useState('');
  const [streamOk, setStreamOk] = useState(false);
  const [serverPick, setServerPick] = useState<string | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);

  const team = captained.find((x) => x.id === (teamId ?? captained[0]?.id)) ?? null;
  const game = byId(team?.game_id ?? null);
  // Server: my pick, else the team's first server, else the usual one for its area.
  const servers = serverOptions(team?.game_id, team?.region);
  const fallbackServer = team?.servers?.[0] ?? (team ? defaultServers(team.game_id, team.region)[0] : undefined) ?? null;
  const server = serverPick === undefined || (serverPick && !servers.some((o) => o.value === serverPick)) ? fallbackServer : serverPick;
  const ranks = (game?.ranks ?? []).map((r) => ({ value: r, label: r }));
  // Day offsets are relative to the date the screen opened (so "Today" keeps meaning that day).
  const scheduledAt = buildScheduledAt(offset, hour, minute, now);
  const timeProblem = scheduleProblem(scheduledAt);
  const rankProblem =
    rankMin && rankMax && game && game.ranks.indexOf(rankMin) > game.ranks.indexOf(rankMax) ? 'The lowest rank must be below the highest rank.' : null;

  const discordCheck = discord.trim() ? validateDiscordInvite(discord) : null;
  const discordProblem = discordCheck && !discordCheck.ok ? discordCheck.error : null;

  const submit = async () => {
    if (!team) return;
    const problem = timeProblem ?? rankProblem ?? discordProblem;
    if (problem) {
      Alert.alert("Can't post yet", problem);
      return;
    }
    setBusy(true);
    try {
      // No dedicated column: the invite rides in the notes; the scrim screen shows it as a button.
      const fullNotes = withDiscordInvite(notes, discordCheck?.ok ? discordCheck.url : null, SCRIM_RULES.notesMax);
      const id = target
        ? await challengeTeam({ teamId: team.id, targetTeamId: target.id, scheduledAt, format, notes: fullNotes })
        : await postScrim({ teamId: team.id, scheduledAt, format, rankMin, rankMax, notes: fullNotes });
      if (server) {
        // Same as streaming: if this fails the scrim exists; the host can set it on the scrim page.
        try {
          await setScrimServer(id, server);
        } catch (e) {
          Alert.alert('Posted without a server', errorMessage(e));
        }
      }
      if (streamOk) {
        // Set before anyone can request, so every requesting team sees it. If this fails the
        // scrim still exists without streaming; the host can turn it on from the scrim page.
        try {
          await setScrimStreaming(id, true);
        } catch (e) {
          Alert.alert('Posted without streaming', errorMessage(e));
        }
      }
      router.replace({ pathname: '/scrims/[id]', params: { id } });
    } catch (e) {
      alertScrimError(target ? "Couldn't send the challenge" : "Couldn't post the scrim", e, team.id);
    } finally {
      setBusy(false);
    }
  };

  if (teams.loading) {
    return (
      <Screen edges={[]}>
        <Stack.Screen options={{ title: screenTitle }} />
        <LoadingState />
      </Screen>
    );
  }
  if (challengeId && !target) {
    return (
      <Screen edges={[]}>
        <Stack.Screen options={{ title: screenTitle }} />
        <EmptyState icon="shield-half-outline" title="Team not found" message="It may have been deleted." />
      </Screen>
    );
  }
  if (target && captained.length === 0) {
    const gameName = byId(target.game_id)?.name ?? target.game_id;
    return (
      <Screen edges={[]}>
        <Stack.Screen options={{ title: screenTitle }} />
        <EmptyState
          icon="shield-half-outline"
          title={`You need a ${gameName} team`}
          message={`Only captains can challenge. Create a ${gameName} team (you'll be captain), invite at least 4 players, then challenge ${target.tag}.`}
          action={<Button title="Create a team" icon="add" onPress={() => router.replace('/teams/new')} />}
        />
      </Screen>
    );
  }
  if (captained.length === 0) {
    return (
      <Screen edges={[]}>
        <Stack.Screen options={{ title: screenTitle }} />
        <EmptyState
          icon="shield-half-outline"
          title="Only captains can post"
          message="Create a team (you'll be its captain), invite at least 4 players, then post a scrim."
          action={<Button title="Create a team" icon="add" onPress={() => router.replace('/teams/new')} />}
        />
      </Screen>
    );
  }

  return (
    <Screen scroll edges={[]}>
      <Stack.Screen options={{ title: screenTitle }} />
      {target ? (
        <View style={s.section}>
          <Text variant="heading">{`Challenging ${teamLabel(target)}`}</Text>
          <Text muted style={{ marginTop: spacing.xs }}>
            Only they can take this slot. Their captain accepts or declines; results count on the ladder.
          </Text>
        </View>
      ) : null}
      <View style={s.section}>
        <Text variant="label" style={s.label}>
          Your team
        </Text>
        <ChipRow>
          {captained.map((x) => (
            <Chip
              key={x.id}
              label={`[${x.tag}] ${x.name} · ${byId(x.game_id)?.name ?? x.game_id}`}
              selected={x.id === team?.id}
              onPress={() => {
                setTeamId(x.id);
                setServerPick(undefined);
                setRankMin(null);
                setRankMax(null);
              }}
            />
          ))}
        </ChipRow>
      </View>

      <View style={s.section}>
        <Text variant="label" style={s.label}>
          When
        </Text>
        <HorizontalChips options={days.map((d) => ({ value: String(d.offset), label: d.label }))} value={String(offset)} onChange={(v) => v !== null && setOffset(Number(v))} />
        <View style={{ height: spacing.sm }} />
        <HorizontalChips options={HOURS} value={String(hour)} onChange={(v) => v !== null && setHour(Number(v))} />
        <View style={{ height: spacing.sm }} />
        <HorizontalChips options={MINUTES} value={String(minute)} onChange={(v) => v !== null && setMinute(Number(v))} />
        <Text variant={timeProblem ? 'body' : 'strong'} style={[s.when, timeProblem ? s.problem : null]}>
          {timeProblem ?? `${formatScrimTime(scheduledAt)} (your time)`}
        </Text>
      </View>

      {servers.length > 0 ? (
        <SelectField
          label="Server"
          options={servers}
          value={server}
          onChange={setServerPick}
          allLabel="Decide later"
          hint={target ? `Where you'll play. ${target.tag} sees it before accepting.` : 'Where you will play. Teams see it before requesting.'}
        />
      ) : null}

      <View style={s.section}>
        <Text variant="label" style={s.label}>
          Format
        </Text>
        <ChipRow>
          {FORMATS.map((f) => (
            <Chip key={f} label={FORMAT_LABELS[f]} selected={f === format} onPress={() => setFormat(f)} />
          ))}
        </ChipRow>
      </View>

      {ranks.length > 0 && !target ? (
        <View style={s.section}>
          <HorizontalChips label="Lowest rank (optional)" options={ranks} value={rankMin} onChange={setRankMin} allLabel="Any" />
          <View style={{ height: spacing.sm }} />
          <HorizontalChips label="Highest rank (optional)" options={ranks} value={rankMax} onChange={setRankMax} allLabel="Any" />
          {rankProblem ? <Text style={[s.when, s.problem]}>{rankProblem}</Text> : null}
        </View>
      ) : null}

      <View style={s.streamRow}>
        <View style={{ flex: 1 }}>
          <Text variant="strong">OK to stream</Text>
          <Text variant="caption">
            {target
              ? `${target.tag} agrees it may be streamed when they accept. Team voice stays off stream unless players agree.`
              : 'Teams that request this scrim agree it may be streamed on YouTube or Twitch. Team voice stays off stream unless players agree.'}
          </Text>
        </View>
        <Switch
          value={streamOk}
          onValueChange={setStreamOk}
          accessibilityLabel="OK to stream this scrim"
          trackColor={{ true: t.colors.primary, false: t.colors.surfaceRaised }}
          thumbColor={t.colors.surface}
        />
      </View>

      <TextField
        label="Notes (optional)"
        value={notes}
        onChangeText={setNotes}
        maxLength={SCRIM_RULES.notesMax}
        multiline
        placeholder="Map pool, server, rules…"
        hint={`${notes.length}/${SCRIM_RULES.notesMax} · Region: your team's region`}
      />

      <TextField
        label="Discord invite (optional)"
        value={discord}
        onChangeText={setDiscord}
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType="url"
        maxLength={DISCORD_LINK_MAX}
        placeholder="https://discord.gg/yourcode"
        error={discordProblem}
        hint="Both teams get an Open in Discord button."
      />

      <Button
        title={target ? `Challenge ${target.tag}` : 'Post scrim'}
        icon={target ? 'flash' : 'flag'}
        onPress={() => void submit()}
        loading={busy}
        disabled={!!timeProblem || !!rankProblem || banned}
      />
      {banned ? <Text muted style={{ marginTop: spacing.sm, textAlign: 'center' }}>{"Your account is paused, so you can't post scrims right now."}</Text> : null}
      <Text variant="caption" style={{ marginTop: spacing.sm, textAlign: 'center' }}>
        Your team needs at least {SCRIM_RULES.minRoster} players. Free to play.
      </Text>
    </Screen>
  );
}

const useStyles = makeStyles((t) =>
  StyleSheet.create({
    section: { marginBottom: spacing.xl },
    label: { marginBottom: spacing.sm, fontFamily: t.fonts.heading, letterSpacing: 2, textTransform: 'uppercase' },
    when: { marginTop: spacing.md },
    problem: { color: t.colors.danger },
    streamRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, marginBottom: spacing.xl },
  }),
);
