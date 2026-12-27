import { router } from 'expo-router';
import { useCallback, useMemo, useState, type ReactElement } from 'react';
import { FlatList, RefreshControl, StyleSheet, Text as RNText, View } from 'react-native';
import { Button, EmptyState, ErrorState, IconButton, ListRow, LoadingState, SegmentedControl, Text } from '../../components/ui';
import type { Region } from '../../lib/types';
import { fontSize, makeStyles, spacing, useTheme } from '../../theme';
import { regionLabel } from '../lfg/format';
import { fetchLadder, useLoader, type MyMembership } from './api';
import { TeamTag } from './components';
import { challengerTeams, LADDER, LADDER_RULES_TEXT, scrimsToQualify } from './logic';
import type { LadderRow } from './types';

type Window = '30' | 'all';
const WINDOWS = [
  { value: '30' as const, label: `Last ${LADDER.days} days` },
  { value: 'all' as const, label: 'All time' },
];

/**
 * The "Ladder" part of the Scrims section: teams ranked by scrim results for one game.
 * `header` is the shared switch + filters block from the board. Needs a game (the ladder is per game).
 */
export function LadderTab({
  gameId,
  region,
  myTeams,
  header,
}: {
  gameId: string | null;
  region: Region | null;
  myTeams: MyMembership[];
  header: ReactElement;
}) {
  const t = useTheme();
  const s = useStyles();
  const [win, setWin] = useState<Window>('30');
  const ladder = useLoader(
    useCallback(() => (gameId ? fetchLadder(gameId, region, win === '30' ? LADDER.days : null) : Promise.resolve([] as LadderRow[])), [gameId, region, win]),
    `ladder-${gameId}-${region}-${win}`,
  );

  const mine = useMemo(() => new Set(myTeams.map((m) => m.team.id)), [myTeams]);
  const captained = useMemo(() => myTeams.filter((m) => m.role === 'captain').map((m) => m.team), [myTeams]);
  const rows = ladder.data ?? [];

  const listHeader = (
    <View style={s.header}>
      {header}
      <SegmentedControl value={win} options={WINDOWS} onChange={setWin} fit accessibilityLabel="Ladder period" style={{ marginTop: spacing.md }} />
      <Text variant="caption" style={{ marginTop: spacing.md }}>
        {LADDER_RULES_TEXT}
        {captained.length > 0 ? ' Tap the bolt to challenge a team.' : ''}
      </Text>
    </View>
  );

  const renderItem = ({ item }: { item: LadderRow }) => {
    const isMine = mine.has(item.team_id);
    const canChallenge = !isMine && challengerTeams(captained, { id: item.team_id, game_id: gameId ?? '' }).length > 0;
    const record = `${item.wins}–${item.losses} · ${item.points} pts`;
    const extra = [
      item.no_shows > 0 ? `${item.no_shows} no-show${item.no_shows === 1 ? '' : 's'}` : null,
      item.late_cancels > 0 ? `${item.late_cancels} late cancel${item.late_cancels === 1 ? '' : 's'}` : null,
      region ? null : regionLabel(item.region),
    ]
      .filter(Boolean)
      .join(' · ');
    const qualify = item.qualified ? `Qualifies · ${item.played} scrims` : scrimsToQualify(item.played) ?? `${item.played} scrims`;
    return (
      <ListRow
        leading={
          <View style={s.lead}>
            <RNText style={[s.rank, { color: item.rank <= 3 ? t.colors.text : t.colors.textMuted, fontFamily: t.fonts.display }]}>{item.rank}</RNText>
            <TeamTag team={item} size={40} highlight={isMine} />
          </View>
        }
        leadingWidth={84}
        title={`${item.name}${isMine ? ' (you)' : ''}`}
        subtitle={record}
        meta={[qualify, extra].filter(Boolean).join(' · ')}
        chevron={!canChallenge}
        trailing={
          canChallenge ? (
            <IconButton
              icon="flash-outline"
              color={t.colors.primary}
              onPress={() => router.push({ pathname: '/scrims/new', params: { challenge: item.team_id } })}
              accessibilityLabel={`Challenge ${item.name}`}
            />
          ) : undefined
        }
        onPress={() => router.push({ pathname: '/teams/[id]', params: { id: item.team_id } })}
        accessibilityLabel={`Rank ${item.rank}, ${item.name}, ${item.points} points, ${item.wins} wins ${item.losses} losses, ${qualify}`}
      />
    );
  };

  return (
    <FlatList
      data={rows}
      keyExtractor={(r) => r.team_id}
      renderItem={renderItem}
      ListHeaderComponent={listHeader}
      contentContainerStyle={s.list}
      initialNumToRender={15}
      windowSize={7}
      refreshControl={<RefreshControl refreshing={ladder.refreshing} onRefresh={() => void ladder.refresh()} tintColor={t.colors.primary} />}
      ListEmptyComponent={
        !gameId ? (
          <EmptyState icon="podium-outline" title="Pick a game" message="The ladder is per game. Choose one above." />
        ) : ladder.loading ? (
          <LoadingState label="Loading the ladder…" />
        ) : ladder.error ? (
          <ErrorState message={ladder.error} onRetry={() => void ladder.reload()} />
        ) : (
          <EmptyState
            icon="podium-outline"
            title="No results yet"
            message="Teams appear here after their first finished scrim. Post or challenge to get on the ladder."
            action={<Button title="Post a scrim" icon="add" onPress={() => router.push('/scrims/new')} />}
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
    lead: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, width: 84 },
    rank: { width: 32, textAlign: 'center', fontSize: fontSize.lg },
  }),
);
