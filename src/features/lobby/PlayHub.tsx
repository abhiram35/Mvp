// The Play tab's home: header (title + party pill), "On now" (who's playing right now), a rating
// reminder when one is due, the Duo card (the one card on the screen), then plain rows for
// Lobbies, Scrims and the next Cup. Every number comes from a real query; a
// count that is unknown is left out (the row keeps its copy, no number).
import { router } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { Button, ListRow, Text } from '../../components/ui';
import { useNow } from '../../lib/hooks';
import { scriptTextStyle, useLanguage, useT } from '../../lib/i18n';
import { spacing, useDesign, useTheme } from '../../theme';
import { useGames } from '../games/useGames';
import type { PartyState } from '../party/api';
import { useLoader } from '../scrims/api';
import { fetchModeCounts, fetchNextCup } from './api';
import { cupWhenT, hubTilesT } from './logic';
import { PartyPill } from './PartyPill';
import { PlayNowSection } from '../playnow/PlayNowSection';
import { RateReminder } from '../reputation/RateReminder';

const RADIUS = 20;

export function PlayHub({
  partyState,
  duoSearching,
  onOpenParty,
  onOpenDuo,
  onCancelDuo,
}: {
  partyState: PartyState;
  /** A duo search is running (the finder keeps it alive while the hub is showing). */
  duoSearching: boolean;
  onOpenParty: () => void;
  onOpenDuo: () => void;
  onCancelDuo: () => void;
}) {
  const t = useTheme();
  const d = useDesign();
  const T = useT();
  const lang = useLanguage();
  const { byId } = useGames();
  const now = useNow(60_000);
  const counts = useLoader(fetchModeCounts, 'mode-counts');
  const cup = useLoader(() => fetchNextCup(), 'next-cup');
  const [refreshing, setRefreshing] = useState(false);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await Promise.allSettled([counts.reload(), cup.reload(), partyState.reload()]);
    setRefreshing(false);
  }, [counts, cup, partyState]);

  const tiles = useMemo(() => hubTilesT(T, counts.data), [T, counts.data]);

  const nextCup = cup.data;
  const cupGame = nextCup ? byId(nextCup.tournament.game_id)?.name : undefined;
  const cupWhen = nextCup ? cupWhenT(T, nextCup.tournament.starts_at, now, lang === 'hi' ? 'hi-IN' : 'en-US') : '';
  const cupTeams = nextCup ? (nextCup.teams && nextCup.teams > 0 ? T('play.hub.cupTeams', { n: nextCup.teams, max: nextCup.tournament.max_teams }) : T('play.hub.cupMax', { max: nextCup.tournament.max_teams })) : '';
  const cupDetail = [cupGame, cupTeams].filter(Boolean).join(' · ');

  return (
    <ScrollView
      contentContainerStyle={s.content}
      refreshControl={
        <RefreshControl refreshing={refreshing} onRefresh={() => void onRefresh()} tintColor={t.colors.primary} colors={[t.colors.primary]} progressBackgroundColor={t.colors.surface} />
      }
    >
      <View style={s.header}>
        <Text variant="title" accessibilityRole="header" style={[s.title, scriptTextStyle(lang, 28)]}>
          {T('tab.play')}
        </Text>
        <PartyPill partyState={partyState} onPress={onOpenParty} />
      </View>

      {/* Who's on right now, and a reminder to rate your last squad. */}
      <PlayNowSection />
      <RateReminder />

      {/* Duo */}
      <View testID="play-duo-card" style={[s.card, s.duo, { backgroundColor: d.surface.raised }]}>
        {duoSearching ? (
          <Pressable onPress={onOpenDuo} accessibilityRole="button" accessibilityLabel={T('play.hub.duoSearchingA11y')} testID="duo-searching">
            <Text variant="heading" style={[s.duoTitle, scriptTextStyle(lang, 22)]}>
              {T('play.hub.duoSearching')}
            </Text>
            <Text variant="label" style={[s.duoSub, scriptTextStyle(lang, 14)]}>
              {T('play.hub.duoSearchingSub')}
            </Text>
          </Pressable>
        ) : (
          <>
            <Text variant="heading" accessibilityRole="header" style={[s.duoTitle, scriptTextStyle(lang, 22)]}>
              {T('play.hub.duoTitle')}
            </Text>
            <Text variant="label" style={[s.duoSub, scriptTextStyle(lang, 14)]}>
              {T('play.hub.duoSub')}
            </Text>
          </>
        )}
        {duoSearching ? (
          <Button title={T('common.cancel')} variant="secondary" onPress={onCancelDuo} accessibilityLabel={T('play.hub.duoCancelA11y')} testID="duo-cancel" backdrop={d.surface.raised} style={s.duoButton} />
        ) : (
          <Button title={T('play.hub.duoCta')} onPress={onOpenDuo} testID="duo-start" backdrop={d.surface.raised} style={s.duoButton} />
        )}
      </View>

      {/* Lobby, Scrims and the next Cup: plain rows under the Duo card, no boxes. */}
      <View style={s.rows}>
        <ListRow
          testID="mode-lobbies"
          icon="people-outline"
          title={T('play.hub.lobbyKicker')}
          subtitle={`${tiles.lobby.title} · ${tiles.lobby.subtitle}`}
          accessibilityLabel={T('play.hub.tileA11y', { kicker: T('play.hub.lobbyKicker'), title: tiles.lobby.title, subtitle: tiles.lobby.subtitle })}
          onPress={() => router.push('/lfg')}
          flush
        />
        <ListRow
          testID="mode-scrims"
          icon="shield-half-outline"
          title={T('play.hub.scrimsKicker')}
          subtitle={`${tiles.scrims.title} · ${tiles.scrims.subtitle}`}
          accessibilityLabel={T('play.hub.tileA11y', { kicker: T('play.hub.scrimsKicker'), title: tiles.scrims.title, subtitle: tiles.scrims.subtitle })}
          onPress={() => router.push('/scrims')}
          flush
        />
        {nextCup ? (
          <ListRow
            testID="mode-cups"
            icon="trophy-outline"
            title={nextCup.tournament.name}
            subtitle={[T('play.hub.cupKicker', { when: cupWhen }), cupDetail].filter(Boolean).join(' · ')}
            accessibilityLabel={T('play.hub.cupA11y', { when: cupWhen, title: nextCup.tournament.name, detail: cupDetail })}
            onPress={() => router.push({ pathname: '/tournaments/[id]', params: { id: nextCup.tournament.id } })}
            divider="none"
            flush
          />
        ) : (
          <ListRow
            testID={cup.loading ? 'cup-skeleton' : 'mode-cups'}
            icon="trophy-outline"
            title={T('play.hub.cupsTitle')}
            subtitle={T('play.hub.cupsSub')}
            accessibilityLabel={T('play.hub.cupsA11y')}
            onPress={() => router.push({ pathname: '/scrims', params: { tab: 'tournaments' } })}
            divider="none"
            flush
          />
        )}
      </View>

      {counts.error && !counts.data && !counts.loading ? (
        <View style={s.error} accessibilityLiveRegion="polite">
          <Text variant="label" style={[{ flex: 1 }, scriptTextStyle(lang, 14)]}>
            {T('play.hub.loadError')}
          </Text>
          <Button title={T('common.tryAgain')} size="sm" variant="ghost" onPress={() => void counts.reload()} />
        </View>
      ) : null}
    </ScrollView>
  );
}

const s = StyleSheet.create({
  content: { paddingHorizontal: spacing.lg + 4, paddingBottom: spacing.section + spacing.xl, gap: spacing.md },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md, paddingTop: spacing.lg, paddingBottom: spacing.sm, minHeight: 64 },
  title: { fontSize: 28, lineHeight: 34, letterSpacing: -0.3, textTransform: 'none', flexShrink: 1 },
  card: { borderRadius: RADIUS, overflow: 'hidden' },
  duo: { padding: 20 },
  duoTitle: { fontSize: 22, lineHeight: 27, textTransform: 'none', letterSpacing: 0 },
  duoSub: { marginTop: 6, lineHeight: 20 },
  duoButton: { marginTop: spacing.lg, alignSelf: 'stretch' },
  rows: { marginTop: spacing.sm },
  error: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
});
