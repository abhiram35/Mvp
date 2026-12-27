import { errorMessage } from '../../lib/supabase';
import { router, Stack } from 'expo-router';
import { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Alert } from '../../lib/dialog';
import { Button, Chip, ChipRow, Screen, SelectField, Text, TextField } from '../../components/ui';
import { useGames } from '../../features/games/useGames';
import { createTeam, setTeamServers } from '../../features/scrims/api';
import { defaultServers } from '../../features/scrims/servers';
import { AREA_OPTIONS, cleanTag, isScrimGame, regionArea, regionForArea, SCRIM_RULES, teamFormProblem, type ScrimArea } from '../../features/scrims/logic';
import type { Region } from '../../lib/types';
import { useMyStatus } from '../../features/moderation/useMyStatus';
import { useAuth } from '../../providers/AuthProvider';
import { makeStyles, spacing } from '../../theme';

export default function CreateTeamScreen() {
  const s = useStyles();
  const { profile } = useAuth();
  const { games } = useGames();
  const { banned } = useMyStatus();
  const scrimGames = useMemo(() => games.filter(isScrimGame), [games]);
  const [gameId, setGameId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [tag, setTag] = useState('');
  // Country-level: all India regions are "India" (same servers). Default: the player's own area.
  const [area, setArea] = useState<ScrimArea | null>(regionArea(profile?.region ?? null));
  const region: Region | null = area ? regionForArea(area, null, profile?.region ?? null) : null;
  const [busy, setBusy] = useState(false);
  const game = gameId ?? scrimGames[0]?.id ?? null;
  const problem = teamFormProblem(name, tag) ?? (region ? null : 'Pick a country or region.');

  const submit = async () => {
    if (!game || !region) return;
    if (problem) {
      Alert.alert('Check your team', problem);
      return;
    }
    setBusy(true);
    try {
      const id = await createTeam(game, name, tag, region);
      // Start with the servers players from this area usually use; the captain can change them.
      const servers = defaultServers(game, region);
      if (servers.length > 0) await setTeamServers(id, servers).catch(() => undefined);
      router.replace({ pathname: '/teams/[id]', params: { id } });
    } catch (e) {
      Alert.alert("Couldn't create the team", errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen scroll edges={[]}>
      <Stack.Screen options={{ title: 'Create a team' }} />
      <View style={s.section}>
        <Text variant="label" style={s.label}>
          Game
        </Text>
        <ChipRow>
          {scrimGames.map((g) => (
            <Chip key={g.id} label={g.name} selected={g.id === game} onPress={() => setGameId(g.id)} />
          ))}
        </ChipRow>
      </View>
      <TextField label="Team name" value={name} onChangeText={setName} maxLength={32} placeholder="Night Owls" autoCapitalize="words" />
      <TextField
        label="Tag"
        value={tag}
        onChangeText={(v) => setTag(cleanTag(v))}
        maxLength={5}
        autoCapitalize="characters"
        autoCorrect={false}
        placeholder="NOWL"
        hint="2–5 letters or numbers, shown like [NOWL]"
      />
      <View style={s.section}>
        <SelectField label="Country / region" options={AREA_OPTIONS} value={area} onChange={(v) => v && setArea(v)} placeholder="Choose where you play from" />
      </View>
      <Button title="Create team" icon="shield-half" onPress={() => void submit()} loading={busy} disabled={!!problem || !game || banned} />
      {banned ? <Text muted style={{ marginTop: spacing.sm, textAlign: 'center' }}>{"Your account is paused, so you can't create a team right now."}</Text> : null}
      <Text variant="caption" style={{ marginTop: spacing.sm, textAlign: 'center' }}>
        {`You'll be the captain. Invite friends from the team page. Scrims need ${SCRIM_RULES.minRoster} players; up to ${SCRIM_RULES.maxRoster} with subs.`}
      </Text>
    </Screen>
  );
}

const useStyles = makeStyles((t) =>
  StyleSheet.create({
    section: { marginBottom: spacing.lg },
    label: { marginBottom: spacing.sm, fontFamily: t.fonts.heading, letterSpacing: 2, textTransform: 'uppercase' },
  }),
);
