// The Play tab's home, laid out like a game's mode select: header (title + party pill), "On now"
// (who's playing right now), a rating reminder when one is due, the big Duo tile in the space's
// colour, then a 2×2 grid of mode tiles (Lobbies, Scrims, the next Cup, Teams). Every number comes
// from a real query; a count that is unknown is left out (the tile keeps its copy, no number).
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { Button, Text } from '../../components/ui';
import { HeroScene, PopIn, RunningEdge } from '../../components/fx';
import { useNow } from '../../lib/hooks';
import { scriptTextStyle, useLanguage, useT } from '../../lib/i18n';
import { spacing, useTheme } from '../../theme';
import { success } from '../arcade/haptics';
import { MODE_COLORS } from '../arcade/modes';
import { ModeTile } from '../arcade/ModeTile';
import { PressScale } from '../arcade/PressScale';
import { paintTile } from '../arcade/tiles';
import { useGames } from '../games/useGames';
import type { PartyState } from '../party/api';
import { useLoader } from '../scrims/api';
import { fetchModeCounts, fetchNextCup } from './api';
import { cupWhenT, hubTilesT } from './logic';
import { PartyPill } from './PartyPill';
import { PlayNowSection } from '../playnow/PlayNowSection';
import { RateReminder } from '../reputation/RateReminder';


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
  const second = t.look.second;
  const { width: screen } = useWindowDimensions();
  const hero = paintTile(t, t.colors.primary, second);
  const T = useT();
  const lang = useLanguage();
  const { byId } = useGames();
  const now = useNow(60_000);
  const counts = useLoader(fetchModeCounts, 'mode-counts');
  const cup = useLoader(() => fetchNextCup(), 'next-cup');
  const pillText = { fontFamily: t.fonts.heading, letterSpacing: t.look.tracking, textTransform: t.look.uppercase ? ('uppercase' as const) : ('none' as const) };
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

      {/* Duo: the hero tile, in the space's colour. While searching, Cancel sits on top of the tile
          as its own button (a button inside a button can't be reached with a screen reader). */}
      <PopIn>
        <View testID="play-duo-card">
        <RunningEdge radius={t.look.card}>
        <ModeTile
          testID={duoSearching ? 'duo-searching' : 'duo-start'}
          title={duoSearching ? T('play.hub.duoSearching') : T('play.hub.duoHero')}
          subtitle={duoSearching ? T('play.hub.duoSearchingSub') : T('play.hub.duoSub')}
          icon={duoSearching ? 'radio' : 'flash'}
          color={t.colors.primary}
          color2={second}
          badge={duoSearching ? T('play.hub.live') : null}
          height={200}
          scene={<HeroScene width={screen - 2 * s.content.paddingHorizontal} ink={hero.ink} />}
          onPress={() => {
            if (!duoSearching) success();
            onOpenDuo();
          }}
          accessibilityLabel={duoSearching ? T('play.hub.duoSearchingA11y') : T('play.hub.duoA11y')}
        >
          {duoSearching ? (
            <View style={s.pillSpace} />
          ) : (
            <View style={[s.pill, { backgroundColor: hero.action.bg }]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
              <Text style={[s.pillText, pillText, { color: hero.action.ink }]}>{T('play.hub.duoCta')}</Text>
              <Ionicons name="play" size={14} color={hero.action.ink} />
            </View>
          )}
        </ModeTile>
        </RunningEdge>
        {duoSearching ? (
          <View style={s.cancel}>
            <PressScale
              onPress={onCancelDuo}
              testID="duo-cancel"
              accessibilityRole="button"
              accessibilityLabel={T('play.hub.duoCancelA11y')}
              hitSlop={8}
              style={[s.pill, { marginTop: 0, backgroundColor: hero.action.bg }]}
              haptic="tick"
            >
              <Ionicons name="close" size={16} color={hero.action.ink} />
              <Text style={[s.pillText, pillText, { color: hero.action.ink }]}>{T('common.cancel')}</Text>
            </PressScale>
          </View>
        ) : null}
        </View>
      </PopIn>
      {/* Modes: a 2×2 grid. */}
      <View style={s.grid}>
        <PopIn index={1} style={s.cell}>
          <ModeTile
            testID="mode-lobbies"
            title={T('play.hub.lobbyKicker')}
            subtitle={tiles.lobby.subtitle}
            badge={counts.data?.lobbies ? T('play.hub.openCount', { n: counts.data.lobbies }) : null}
            icon="people"
            color={MODE_COLORS.lobbies}
            onPress={() => router.push('/lfg')}
            accessibilityLabel={T('play.hub.tileA11y', { kicker: T('play.hub.lobbyKicker'), title: tiles.lobby.title, subtitle: tiles.lobby.subtitle })}
          />
        </PopIn>
        <PopIn index={2} style={s.cell}>
          <ModeTile
            testID="mode-scrims"
            title={T('play.hub.scrimsKicker')}
            subtitle={tiles.scrims.subtitle}
            badge={counts.data?.scrims ? T('play.hub.openCount', { n: counts.data.scrims }) : null}
            icon="shield-half"
            color={MODE_COLORS.scrims}
            onPress={() => router.push('/scrims')}
            accessibilityLabel={T('play.hub.tileA11y', { kicker: T('play.hub.scrimsKicker'), title: tiles.scrims.title, subtitle: tiles.scrims.subtitle })}
          />
        </PopIn>
      </View>
      <View style={s.grid}>
        <PopIn index={3} style={s.cell}>
          {nextCup ? (
            <ModeTile
              testID="mode-cups"
              title={T('play.hub.cupsKicker')}
              subtitle={[nextCup.tournament.name, cupWhen].filter(Boolean).join(' · ')}
              badge={counts.data?.cups ? T('play.hub.live') : null}
              icon="trophy"
              color={MODE_COLORS.cups}
              onPress={() => router.push({ pathname: '/tournaments/[id]', params: { id: nextCup.tournament.id } })}
              accessibilityLabel={T('play.hub.cupA11y', { when: cupWhen, title: nextCup.tournament.name, detail: cupDetail })}
            />
          ) : (
            <ModeTile
              testID={cup.loading ? 'cup-skeleton' : 'mode-cups'}
              title={T('play.hub.cupsKicker')}
              subtitle={T('play.hub.cupsSub')}
              badge={counts.data?.cups ? T('play.hub.live') : null}
              icon="trophy"
              color={MODE_COLORS.cups}
              onPress={() => router.push({ pathname: '/scrims', params: { tab: 'tournaments' } })}
              accessibilityLabel={T('play.hub.cupsA11y')}
            />
          )}
        </PopIn>
        <PopIn index={4} style={s.cell}>
          <ModeTile
            testID="mode-teams"
            title={T('play.hub.teamsKicker')}
            subtitle={T('play.hub.teamsSub')}
            icon="flag"
            color={MODE_COLORS.teams}
            onPress={() => router.push('/teams')}
            accessibilityLabel={T('play.hub.teamsA11y')}
          />
        </PopIn>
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
  title: { fontSize: 28, lineHeight: 34, flexShrink: 1 },
  grid: { flexDirection: 'row', gap: spacing.md },
  cell: { flex: 1 },
  pill: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 6, marginTop: spacing.md, paddingHorizontal: 16, height: 36, borderRadius: 18 },
  pillSpace: { height: 36 + spacing.md },
  cancel: { position: 'absolute', left: 14, bottom: 14 },
  pillText: { fontSize: 15, lineHeight: 20 },
  error: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
});
