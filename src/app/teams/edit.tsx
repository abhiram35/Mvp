import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { Pressable, StyleSheet, View } from 'react-native';
import { Alert } from '../../lib/dialog';
import { Avatar, Button, Chip, ChipRow, EmptyState, ErrorState, LoadingState, MultiSelectField, Screen, SectionHeader, SelectField, Text, TextField } from '../../components/ui';
import { serverOptions } from '../../features/scrims/servers';
import { useGames } from '../../features/games/useGames';
import { useMyStatus } from '../../features/moderation/useMyStatus';
import { changeTeamGame, deleteTeam, fetchTeam, fetchTeamMembers, removeTeamMember, setTeamMemberRole, setTeamServers, updateTeam, useLoader } from '../../features/scrims/api';
import { AREA_OPTIONS, cleanTag, isScrimGame, regionArea, regionForArea, ROLE_LABELS, teamFormProblem } from '../../features/scrims/logic';
import type { TeamMember, TeamRole } from '../../features/scrims/types';
import { isHiddenPlayer } from '../../lib/players';
import { usePlayerName } from '../../lib/safety';
import { errorMessage } from '../../lib/supabase';
import type { Region } from '../../lib/types';
import { useUserId } from '../../providers/AuthProvider';
import { makeStyles, spacing, useTheme } from '../../theme';

/** Captain only: rename, change tag / region, roles and captaincy, remove players, move game, delete. */
export default function EditTeamScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const t = useTheme();
  const s = useStyles();
  const myId = useUserId();
  const playerLabel = usePlayerName();
  const { games, byId } = useGames();
  const { banned } = useMyStatus();
  const scrimGames = useMemo(() => games.filter(isScrimGame), [games]);
  const [busy, setBusy] = useState<string | null>(null);
  const [openMember, setOpenMember] = useState<string | null>(null);

  const data = useLoader(
    useCallback(async () => {
      const team = await fetchTeam(String(id));
      if (!team) return null;
      return { team, members: await fetchTeamMembers(team.id) };
    }, [id]),
    `team-edit-${id}`,
  );
  const team = data.data?.team ?? null;
  const members = data.data?.members ?? [];

  // Drafts start empty and fall back to the saved values, so a reload never overwrites typing.
  const [nameDraft, setNameDraft] = useState<string | null>(null);
  const [tagDraft, setTagDraft] = useState<string | null>(null);
  const [regionDraft, setRegionDraft] = useState<Region | null>(null);
  const [gameDraft, setGameDraft] = useState<string | null>(null);
  const name = nameDraft ?? team?.name ?? '';
  const tag = tagDraft ?? team?.tag ?? '';
  const region = regionDraft ?? team?.region ?? null;
  const game = gameDraft ?? team?.game_id ?? null;
  const problem = teamFormProblem(name, tag) ?? (region ? null : 'Pick a country or region.');
  const changed = !!team && (name.trim() !== team.name || tag !== team.tag || region !== team.region);
  const area = regionArea(region);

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
        <Stack.Screen options={{ title: 'Edit team' }} />
        <LoadingState />
      </Screen>
    );
  }
  if (data.error && !data.data) {
    return (
      <Screen edges={[]}>
        <Stack.Screen options={{ title: 'Edit team' }} />
        <ErrorState message={data.error} onRetry={() => void data.reload()} />
      </Screen>
    );
  }
  if (!team) {
    return (
      <Screen edges={[]}>
        <Stack.Screen options={{ title: 'Edit team' }} />
        <EmptyState icon="shield-half-outline" title="Team not found" message="It may have been deleted." />
      </Screen>
    );
  }
  if (team.captain_id !== myId) {
    return (
      <Screen edges={[]}>
        <Stack.Screen options={{ title: 'Edit team' }} />
        <EmptyState icon="lock-closed-outline" title="Only the captain can edit" message="Ask your captain to make changes, or to make you captain." />
      </Screen>
    );
  }

  const save = () => {
    if (!region) return;
    if (problem) {
      Alert.alert('Check your team', problem);
      return;
    }
    void act('save', () => updateTeam(team.id, name, tag, region), "Couldn't save", () => {
      setNameDraft(null);
      setTagDraft(null);
      setRegionDraft(null);
      void data.reload();
    });
  };

  const setRole = (m: TeamMember, role: TeamRole) => {
    const who = playerLabel(m.profile);
    if (role === 'captain') {
      Alert.alert(`Make ${who} captain?`, "You'll become a player. Only the captain can post scrims, accept challenges and edit the team.", [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Make captain',
          onPress: () => void act(`role-${m.profile_id}`, () => setTeamMemberRole(team.id, m.profile_id, 'captain'), "Couldn't change the captain", () => router.back()),
        },
      ]);
      return;
    }
    void act(`role-${m.profile_id}`, () => setTeamMemberRole(team.id, m.profile_id, role), "Couldn't change the role");
  };

  const remove = (m: TeamMember) => {
    const who = playerLabel(m.profile);
    Alert.alert(`Remove ${who}?`, 'They can be invited again later.', [
      { text: 'Keep', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: () => void act(`rm-${m.profile_id}`, () => removeTeamMember(team.id, m.profile_id), "Couldn't remove") },
    ]);
  };

  const moveGame = () => {
    if (!game || game === team.game_id) return;
    const to = byId(game)?.name ?? game;
    Alert.alert(
      `Move ${team.name} to ${to}?`,
      `Everyone on the roster moves with the team. Past scrims stay in your history, but your ladder place starts again in ${to}. Pending invites and requests are cancelled.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Move team',
          onPress: () =>
            void act('game', () => changeTeamGame(team.id, game), "Couldn't change the game", () => {
              setGameDraft(null);
              void data.reload();
            }),
        },
      ],
    );
  };

  const confirmDelete = () =>
    Alert.alert(`Delete ${team.name}?`, 'The team and its roster are removed for everyone. Upcoming scrims are cancelled and the other teams are told. This cannot be undone.', [
      { text: 'Keep team', style: 'cancel' },
      { text: 'Delete team', style: 'destructive', onPress: () => void act('delete', () => deleteTeam(team.id), "Couldn't delete the team", () => router.replace('/teams')) },
    ]);

  return (
    <Screen scroll edges={[]}>
      <Stack.Screen options={{ title: 'Edit team' }} />

      <SectionHeader title="Team" style={s.sectionHead} />
      <TextField label="Team name" value={name} onChangeText={setNameDraft} maxLength={32} autoCapitalize="words" />
      <TextField
        label="Tag"
        value={tag}
        onChangeText={(v) => setTagDraft(cleanTag(v))}
        maxLength={5}
        autoCapitalize="characters"
        autoCorrect={false}
        hint="2–5 letters or numbers, shown like [NOWL]"
      />
      <SelectField label="Country / region" options={AREA_OPTIONS} value={area} onChange={(v) => v && setRegionDraft(regionForArea(v, team.region))} />
      <Button title="Save changes" icon="checkmark" style={{ marginTop: spacing.lg }} onPress={save} loading={busy === 'save'} disabled={!changed || !!problem || banned} />

      <SectionHeader title="Servers" style={s.sectionHead} />
      <MultiSelectField
        label="Servers we can play on"
        values={team.servers ?? []}
        options={serverOptions(team.game_id, team.region)}
        onChange={(v) => void act('servers', () => setTeamServers(team.id, v), "Couldn't save the servers")}
        placeholder="Any server"
        hint="The Scrims board shows scrims on these servers first. Your scrims default to the first one."
      />

      <SectionHeader title={`Roster (${members.length})`} style={s.sectionHead} />
      {members.map((m) => {
        const who = playerLabel(m.profile);
        const me = m.profile_id === myId;
        const rowBusy = busy === `role-${m.profile_id}` || busy === `rm-${m.profile_id}`;
        const open = openMember === m.profile_id;
        return (
          <View key={m.profile_id} style={[s.member, { borderBottomColor: t.colors.border }]}>
            <Pressable
              style={s.memberTop}
              disabled={me}
              onPress={() => setOpenMember(open ? null : m.profile_id)}
              accessibilityRole={me ? undefined : 'button'}
              accessibilityState={me ? undefined : { expanded: open }}
              accessibilityLabel={`${who}, ${ROLE_LABELS[m.role]}${me ? '' : open ? ', hide options' : ', show options'}`}
            >
              <Avatar uri={m.profile?.avatar_url} name={who} size={40} highlight={m.role === 'captain'} icon={isHiddenPlayer(m.profile) ? 'person' : undefined} />
              <View style={{ flex: 1 }}>
                <Text variant="strong" numberOfLines={1}>
                  {who}
                  {me ? ' (you)' : ''}
                </Text>
                <Text variant="caption">{ROLE_LABELS[m.role]}</Text>
              </View>
              {me ? null : <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={18} color={t.colors.textMuted} />}
            </Pressable>
            {me || !open ? null : (
              <View style={s.memberActions}>
                <ChipRow>
                  <Chip label="Player" selected={m.role === 'player'} onPress={() => (m.role === 'player' || rowBusy ? undefined : setRole(m, 'player'))} />
                  <Chip label="Sub" selected={m.role === 'sub'} onPress={() => (m.role === 'sub' || rowBusy ? undefined : setRole(m, 'sub'))} />
                </ChipRow>
                <View style={s.btnRow}>
                  <Button title="Make captain" size="sm" variant="secondary" icon="ribbon-outline" style={{ flex: 1 }} loading={busy === `role-${m.profile_id}`} disabled={rowBusy} onPress={() => setRole(m, 'captain')} />
                  <Button title="Remove" size="sm" variant="ghost" icon="person-remove-outline" style={{ flex: 1 }} loading={busy === `rm-${m.profile_id}`} disabled={rowBusy} onPress={() => remove(m)} />
                </View>
              </View>
            )}
          </View>
        );
      })}
      <Text variant="caption" style={{ marginTop: spacing.sm }}>
        Tap a player to change their role, make them captain or remove them. To swap a player, remove them and invite someone new from the team page.
      </Text>

      <SectionHeader title="Game" style={s.sectionHead} />
      <ChipRow>
        {scrimGames.map((g) => (
          <Chip key={g.id} label={g.name} selected={g.id === game} onPress={() => setGameDraft(g.id)} />
        ))}
      </ChipRow>
      {game && game !== team.game_id ? (
        <Button title={`Move team to ${byId(game)?.name ?? game}`} icon="swap-horizontal" variant="secondary" style={{ marginTop: spacing.md }} onPress={moveGame} loading={busy === 'game'} disabled={banned} />
      ) : (
        <Text variant="caption" style={{ marginTop: spacing.sm }}>
          {`Plays ${byId(team.game_id)?.name ?? team.game_id}. Finish or cancel upcoming scrims before moving to another game.`}
        </Text>
      )}

      <SectionHeader title="Delete team" style={s.sectionHead} />
      <Text muted style={{ marginBottom: spacing.md }}>
        Removes the team for everyone and cancels its upcoming scrims. Withdraw from tournaments first.
      </Text>
      <Button title="Delete team" variant="danger" icon="trash-outline" onPress={confirmDelete} loading={busy === 'delete'} />
    </Screen>
  );
}

const useStyles = makeStyles(() =>
  StyleSheet.create({
    sectionHead: { marginTop: spacing.xl, marginBottom: spacing.sm },
    member: { paddingVertical: spacing.sm, borderBottomWidth: StyleSheet.hairlineWidth, gap: spacing.sm },
    memberTop: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 48 },
    memberActions: { gap: spacing.sm },
    btnRow: { flexDirection: 'row', gap: spacing.sm },
  }),
);
