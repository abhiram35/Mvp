// Post an opening: the captain says which role they need, how many spots, mic, a note.
// Players see it on Scrims → Recruit and apply; the captain answers on the team page.
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Alert } from '../../lib/dialog';
import { Button, Chip, ChipRow, EmptyState, ErrorState, LoadingState, Screen, Text, TextField } from '../../components/ui';
import { SwitchRow } from '../../features/notifications/PrefsParts';
import { useGames } from '../../features/games/useGames';
import { useMyStatus } from '../../features/moderation/useMyStatus';
import { fetchTeam, useLoader } from '../../features/scrims/api';
import { openingRoleOptions, postOpeningProblem, RECRUIT, roleLabel, rosterLine, spotsAvailable, spotsLabel } from '../../features/scrims/recruit';
import { fetchTeamOpenings, fetchTeamSize, postTeamOpening } from '../../features/scrims/recruitApi';
import { errorMessage } from '../../lib/supabase';
import { useUserId } from '../../providers/AuthProvider';
import { makeStyles, spacing } from '../../theme';

export default function PostOpeningScreen() {
  const { team: teamId } = useLocalSearchParams<{ team: string }>();
  const s = useStyles();
  const myId = useUserId();
  const { byId } = useGames();
  const { banned } = useMyStatus();
  const [role, setRole] = useState('any');
  const [spots, setSpots] = useState(1);
  const [mic, setMic] = useState(true);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  const data = useLoader(
    useCallback(async () => {
      const team = await fetchTeam(String(teamId));
      if (!team) return null;
      const [size, listings] = await Promise.all([fetchTeamSize(team.id), fetchTeamOpenings(team.id)]);
      return { team, size, listings };
    }, [teamId]),
    `post-opening-${teamId}`,
  );

  if (data.loading) {
    return (
      <Screen edges={[]}>
        <Stack.Screen options={{ title: 'Post an opening' }} />
        <LoadingState />
      </Screen>
    );
  }
  if (data.error && !data.data) {
    return (
      <Screen edges={[]}>
        <Stack.Screen options={{ title: 'Post an opening' }} />
        <ErrorState message={data.error} onRetry={() => void data.reload()} />
      </Screen>
    );
  }
  const d = data.data;
  if (!d || d.team.captain_id !== myId) {
    return (
      <Screen edges={[]}>
        <Stack.Screen options={{ title: 'Post an opening' }} />
        <EmptyState icon="shield-half-outline" title={d ? 'Only the captain can post openings' : 'Team not found'} message={d ? 'Ask your captain to post one.' : 'It may have been disbanded.'} />
      </Screen>
    );
  }

  const { team, size, listings } = d;
  const max = spotsAvailable(size, listings);
  const problem = postOpeningProblem(size, listings);
  const pick = Math.min(spots, Math.max(1, max));
  const game = byId(team.game_id)?.name ?? null;
  const preview = [role === 'any' ? 'Any role' : roleLabel(role), spotsLabel(pick), mic ? 'Mic needed' : null].filter(Boolean).join(' · ');

  const submit = async () => {
    setBusy(true);
    try {
      await postTeamOpening({ teamId: team.id, role, spots: pick, mic, note });
      Alert.alert('Opening posted', 'Players can apply from Scrims → Recruit. You answer them on your team page.', [{ text: 'OK', onPress: () => router.back() }]);
    } catch (e) {
      Alert.alert("Couldn't post the opening", errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen scroll edges={[]}>
      <Stack.Screen options={{ title: 'Post an opening' }} />
      <Text variant="strong">{`${team.name} [${team.tag}]`}</Text>
      <Text variant="caption" style={{ marginBottom: spacing.lg }}>
        {[game, rosterLine(size)].filter(Boolean).join(' · ')}
      </Text>

      <View style={s.section}>
        <Text variant="label" style={s.label}>
          Role you need
        </Text>
        <ChipRow>
          {openingRoleOptions(team.game_id).map((r) => (
            <Chip key={r.value} label={r.label} selected={r.value === role} onPress={() => setRole(r.value)} />
          ))}
        </ChipRow>
        {role === 'sub' ? <Text variant="caption" style={{ marginTop: spacing.xs }}>Players you accept join as subs.</Text> : null}
      </View>

      <View style={s.section}>
        <Text variant="label" style={s.label}>
          Spots
        </Text>
        <ChipRow>
          {Array.from({ length: Math.max(1, max) }, (_, i) => i + 1).map((n) => (
            <Chip key={n} label={String(n)} selected={n === pick} onPress={() => setSpots(n)} />
          ))}
        </ChipRow>
        <Text variant="caption" style={{ marginTop: spacing.xs }}>
          {max > 0 ? `Room for ${max} more on this listing (rosters hold 7 with subs).` : 'No free spots left to list.'}
        </Text>
      </View>

      <SwitchRow title="Mic needed" subtitle="Players without a mic will see this before applying." value={mic} onValueChange={setMic} icon="mic-outline" />

      <TextField
        label="Note (optional)"
        value={note}
        onChangeText={setNote}
        maxLength={RECRUIT.noteMax}
        multiline
        placeholder="Rank you're looking for, when you play, what you're aiming for"
        hint={`${note.trim().length}/${RECRUIT.noteMax}`}
      />

      <Text variant="caption" style={{ marginBottom: spacing.md }}>
        {`Players see: Needs ${preview}. Listings end after ${RECRUIT.listingDays} days; bump them from your team page.`}
      </Text>
      <Button title="Post opening" icon="megaphone-outline" onPress={() => void submit()} loading={busy} disabled={!!problem || banned} />
      {problem ? <Text variant="caption" style={{ marginTop: spacing.sm, textAlign: 'center' }}>{problem}</Text> : null}
      {banned ? <Text variant="caption" style={{ marginTop: spacing.sm, textAlign: 'center' }}>{"Your account is paused, so you can't post right now."}</Text> : null}
    </Screen>
  );
}

const useStyles = makeStyles((t) =>
  StyleSheet.create({
    section: { marginBottom: spacing.lg },
    label: { marginBottom: spacing.sm, fontFamily: t.fonts.heading, letterSpacing: 2, textTransform: 'uppercase' },
  }),
);
