// "Looking for a team": one post per game with the roles I play (up to 3), servers, mic and a note.
// Captains find it on Scrims → Recruit → Players looking and invite me. Joining any team for the
// game closes it. On a team for the game already: no form, only "Leave your team first".
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Alert } from '../../lib/dialog';
import { Button, Chip, ChipRow, ErrorState, LoadingState, Screen, Text, TextField } from '../../components/ui';
import { useGames } from '../../features/games/useGames';
import { useMyStatus } from '../../features/moderation/useMyStatus';
import { SwitchRow } from '../../features/notifications/PrefsParts';
import { fetchMyTeams, useLoader } from '../../features/scrims/api';
import { isScrimGame } from '../../features/scrims/logic';
import { freeAgentProblem, leaveFirstText, listingEndsIn, playerRoleOptions, RECRUIT, teamForGame, toggleRole } from '../../features/scrims/recruit';
import { closeFreeAgent, fetchMyFreeAgentPosts, postFreeAgent } from '../../features/scrims/recruitApi';
import { defaultServers, gameServers } from '../../features/scrims/servers';
import type { MyFreeAgentPost } from '../../features/scrims/types';
import { useNow } from '../../lib/hooks';
import { errorMessage } from '../../lib/supabase';
import { useAuth } from '../../providers/AuthProvider';
import { makeStyles, spacing } from '../../theme';

interface Draft {
  roles: string[];
  servers: string[];
  mic: boolean;
  note: string;
}

export default function LookingForTeamScreen() {
  const params = useLocalSearchParams<{ game?: string }>();
  const s = useStyles();
  const { profile } = useAuth();
  const myId = profile?.id ?? null;
  const { games } = useGames();
  const { banned } = useMyStatus();
  const scrimGames = useMemo(() => games.filter(isScrimGame), [games]);
  const [gamePick, setGamePick] = useState<string | null>(params.game ?? null);
  const gameId = gamePick ?? scrimGames[0]?.id ?? null;
  const gameName = scrimGames.find((g) => g.id === gameId)?.name ?? null;
  // Edits per game; untouched games show the saved post (or defaults).
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [busy, setBusy] = useState<'save' | 'close' | null>(null);
  const now = useNow(60_000);

  const data = useLoader(
    useCallback(async () => {
      if (!myId) return { posts: [] as MyFreeAgentPost[], myTeams: [] };
      const [posts, myTeams] = await Promise.all([fetchMyFreeAgentPosts(myId), fetchMyTeams(myId)]);
      return { posts, myTeams };
    }, [myId]),
    `lft-${myId}`,
  );

  if (data.loading) {
    return (
      <Screen edges={[]}>
        <Stack.Screen options={{ title: 'Looking for a team' }} />
        <LoadingState />
      </Screen>
    );
  }
  if (data.error && !data.data) {
    return (
      <Screen edges={[]}>
        <Stack.Screen options={{ title: 'Looking for a team' }} />
        <ErrorState message={data.error} onRetry={() => void data.reload()} />
      </Screen>
    );
  }

  const posts = data.data?.posts ?? [];
  const saved = posts.find((p) => p.game_id === gameId) ?? null;
  const open = !!saved && saved.status === 'open' && new Date(saved.expires_at).getTime() > now;
  const onTeam = gameId ? teamForGame(data.data?.myTeams ?? [], gameId) : null;
  const draft: Draft = (gameId && drafts[gameId]) || {
    roles: saved?.roles ?? [],
    servers: saved?.servers ?? (gameId ? defaultServers(gameId, profile?.region ?? null) : []),
    mic: saved?.mic ?? true,
    note: saved?.note ?? '',
  };
  const edit = (patch: Partial<Draft>) => gameId && setDrafts((all) => ({ ...all, [gameId]: { ...draft, ...patch } }));
  const problem = freeAgentProblem(draft.roles, draft.note);

  const save = async () => {
    if (!gameId) return;
    setBusy('save');
    try {
      await postFreeAgent({ gameId, ...draft });
      Alert.alert(open ? 'Post updated' : "You're listed", 'Captains can now find you under Scrims → Recruit → Players looking and invite you.', [
        { text: 'OK', onPress: () => router.back() },
      ]);
    } catch (e) {
      Alert.alert("Couldn't save your post", errorMessage(e));
    } finally {
      setBusy(null);
    }
  };
  const close = () =>
    Alert.alert('Take your post down?', 'Captains will stop seeing you. Your applications stay open.', [
      { text: 'Keep it', style: 'cancel' },
      {
        text: 'Take down',
        style: 'destructive',
        onPress: () => {
          if (!gameId) return;
          setBusy('close');
          closeFreeAgent(gameId)
            .then(
              () => router.back(),
              (e: unknown) => Alert.alert("Couldn't take it down", errorMessage(e)),
            )
            .finally(() => setBusy(null));
        },
      },
    ]);

  return (
    <Screen scroll edges={[]}>
      <Stack.Screen options={{ title: 'Looking for a team' }} />
      <Text muted style={{ marginBottom: spacing.lg }}>
        Captains who need players see your post and can invite you. It ends after {RECRUIT.listingDays} days, or as soon as you join a team.
      </Text>

      {scrimGames.length > 1 ? (
        <View style={s.section}>
          <Text variant="label" style={s.label}>
            Game
          </Text>
          <ChipRow>
            {scrimGames.map((g) => (
              <Chip key={g.id} label={g.name} selected={g.id === gameId} onPress={() => setGamePick(g.id)} />
            ))}
          </ChipRow>
        </View>
      ) : null}

      {onTeam ? (
        <>
          <Text muted>{leaveFirstText(onTeam.team.tag, gameName, 'list')}</Text>
          <Button
            title="Open my team"
            variant="secondary"
            style={{ marginTop: spacing.lg }}
            onPress={() => router.push({ pathname: '/teams/[id]', params: { id: onTeam.team.id } })}
          />
        </>
      ) : (
        <>
          <View style={s.section}>
            <Text variant="label" style={s.label}>
              Roles you play (up to {RECRUIT.maxRoles})
            </Text>
            <ChipRow>
              {playerRoleOptions(gameId).map((r) => (
                <Chip key={r.value} label={r.label} selected={draft.roles.includes(r.value)} onPress={() => edit({ roles: toggleRole(draft.roles, r.value) })} />
              ))}
            </ChipRow>
          </View>

          {gameServers(gameId).length > 0 ? (
            <View style={s.section}>
              <Text variant="label" style={s.label}>
                Servers you can play on
              </Text>
              <ChipRow>
                {gameServers(gameId).map((sv) => {
                  const on = draft.servers.includes(sv.id);
                  return (
                    <Chip
                      key={sv.id}
                      label={sv.label}
                      selected={on}
                      onPress={() => edit({ servers: on ? draft.servers.filter((x) => x !== sv.id) : [...draft.servers, sv.id] })}
                    />
                  );
                })}
              </ChipRow>
            </View>
          ) : null}

          <SwitchRow title="I have a mic" value={draft.mic} onValueChange={(mic) => edit({ mic })} icon="mic-outline" />

          <TextField
            label="About you (optional)"
            value={draft.note}
            onChangeText={(note) => edit({ note })}
            maxLength={RECRUIT.noteMax}
            multiline
            placeholder="Rank, agents or weapons you main, when you play, what you're looking for"
            hint={`${draft.note.trim().length}/${RECRUIT.noteMax}`}
          />

          <Button title={open ? 'Save changes' : 'List me'} icon="megaphone-outline" onPress={() => void save()} loading={busy === 'save'} disabled={!!problem || banned} />
          {problem ? <Text variant="caption" style={{ marginTop: spacing.sm, textAlign: 'center' }}>{problem}</Text> : null}
          {open && saved ? (
            <>
              <Text variant="caption" style={{ marginTop: spacing.sm, textAlign: 'center' }}>
                {`Listed now · ${listingEndsIn(saved.expires_at, now)}. Saving moves you back to the top.`}
              </Text>
              <Button title="Take my post down" variant="ghost" onPress={close} loading={busy === 'close'} style={{ marginTop: spacing.md }} />
            </>
          ) : null}
          <Text variant="caption" style={{ marginTop: spacing.lg, textAlign: 'center' }}>
            {banned ? "Your account is paused, so you can't post right now." : 'Posts by players under 18 are shown only to their friends and other under-18 players.'}
          </Text>
        </>
      )}
    </Screen>
  );
}

const useStyles = makeStyles((t) =>
  StyleSheet.create({
    section: { marginBottom: spacing.lg },
    label: { marginBottom: spacing.sm, fontFamily: t.fonts.heading, letterSpacing: 2, textTransform: 'uppercase' },
  }),
);
