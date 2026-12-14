// The Play tab's home: a clean hub of cards. Header (title + party pill), the Duo hero card, the
// Lobby and Scrims tiles, and the next Cup. Every number comes from a real query; a count that
// is unknown is left out (the tile keeps its copy, no number).
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useCallback, useMemo, useState, type ReactNode } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { Button, Text } from '../../components/ui';
import { useNow } from '../../lib/hooks';
import { scriptTextStyle, useLanguage, useT } from '../../lib/i18n';
import { spacing, useDesign, useTheme } from '../../theme';
import { useGames } from '../games/useGames';
import type { PartyState } from '../party/api';
import { useLoader } from '../scrims/api';
import { fetchModeCounts, fetchNextCup } from './api';
import { cupWhenT, hubTilesT } from './logic';
import { PartyPill } from './PartyPill';

const RADIUS = 20;

/** A raised, pressable card. One target, one label. */
function HubCard({
  onPress,
  label,
  hint,
  testID,
  style,
  children,
}: {
  onPress: () => void;
  label: string;
  hint?: string;
  testID?: string;
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
}) {
  const d = useDesign();
  return (
    <Pressable
      onPress={onPress}
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={hint}
      style={({ pressed }) => [s.card, { backgroundColor: pressed ? d.surface.high : d.surface.raised }, style]}
    >
      {children}
    </Pressable>
  );
}

function Kicker({ children, color }: { children: string; color: string }) {
  const lang = useLanguage();
  return (
    <Text variant="kicker" numberOfLines={1} style={[s.kicker, { color }, scriptTextStyle(lang, 12)]}>
      {children}
    </Text>
  );
}

function Tile({ kicker, title, subtitle, a11y, testID, onPress }: { kicker: string; title: string; subtitle: string; a11y: string; testID: string; onPress: () => void }) {
  const t = useTheme();
  const lang = useLanguage();
  return (
    <HubCard onPress={onPress} label={a11y} testID={testID} style={s.tile}>
      <Kicker color={t.colors.textMuted}>{kicker}</Kicker>
      <Text variant="heading" numberOfLines={3} style={[s.tileTitle, scriptTextStyle(lang, 17)]}>
        {title}
      </Text>
      <Text variant="label" numberOfLines={3} style={scriptTextStyle(lang, 13)}>
        {subtitle}
      </Text>
    </HubCard>
  );
}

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
  const accent = d.primaryText;
  const muted = t.colors.textMuted;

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

      {/* Duo */}
      <View testID="play-duo-card" style={[s.card, s.duo, { backgroundColor: d.surface.raised }]}>
        <Kicker color={accent}>{T('play.hub.duoKicker')}</Kicker>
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

      {/* Lobby + Scrims */}
      <View style={s.tiles}>
        <Tile
          testID="mode-lobbies"
          kicker={T('play.hub.lobbyKicker')}
          title={tiles.lobby.title}
          subtitle={tiles.lobby.subtitle}
          a11y={T('play.hub.tileA11y', { kicker: T('play.hub.lobbyKicker'), title: tiles.lobby.title, subtitle: tiles.lobby.subtitle })}
          onPress={() => router.push('/lfg')}
        />
        <Tile
          testID="mode-scrims"
          kicker={T('play.hub.scrimsKicker')}
          title={tiles.scrims.title}
          subtitle={tiles.scrims.subtitle}
          a11y={T('play.hub.tileA11y', { kicker: T('play.hub.scrimsKicker'), title: tiles.scrims.title, subtitle: tiles.scrims.subtitle })}
          onPress={() => router.push('/scrims')}
        />
      </View>

      {/* Cup */}
      {cup.loading && !nextCup ? (
        <View style={[s.card, s.cup, { backgroundColor: d.surface.raised }]} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden testID="cup-skeleton">
          <View style={{ flex: 1, gap: spacing.sm }}>
            <View style={[s.bar, { width: '40%', backgroundColor: d.track }]} />
            <View style={[s.bar, { width: '75%', height: 18, backgroundColor: d.track }]} />
            <View style={[s.bar, { width: '55%', backgroundColor: d.track }]} />
          </View>
        </View>
      ) : nextCup ? (
        <HubCard
          testID="mode-cups"
          onPress={() => router.push({ pathname: '/tournaments/[id]', params: { id: nextCup.tournament.id } })}
          label={T('play.hub.cupA11y', { when: cupWhen, title: nextCup.tournament.name, detail: cupDetail })}
          style={s.cup}
        >
          <View style={{ flex: 1 }}>
            <Kicker color={muted}>{T('play.hub.cupKicker', { when: cupWhen })}</Kicker>
            <Text variant="heading" numberOfLines={2} style={[s.cupTitle, scriptTextStyle(lang, 17)]}>
              {nextCup.tournament.name}
            </Text>
            {cupDetail ? (
              <Text variant="label" numberOfLines={2} style={[s.cupSub, scriptTextStyle(lang, 13)]}>
                {cupDetail}
              </Text>
            ) : null}
          </View>
          <Ionicons name="chevron-forward" size={20} color={t.colors.textFaint} />
        </HubCard>
      ) : (
        <HubCard testID="mode-cups" onPress={() => router.push({ pathname: '/scrims', params: { tab: 'tournaments' } })} label={T('play.hub.cupsA11y')} style={s.cup}>
          <View style={{ flex: 1 }}>
            <Kicker color={muted}>{T('play.hub.cupsKicker')}</Kicker>
            <Text variant="heading" numberOfLines={2} style={[s.cupTitle, scriptTextStyle(lang, 17)]}>
              {T('play.hub.cupsTitle')}
            </Text>
            <Text variant="label" numberOfLines={2} style={[s.cupSub, scriptTextStyle(lang, 13)]}>
              {T('play.hub.cupsSub')}
            </Text>
          </View>
          <Ionicons name="chevron-forward" size={20} color={t.colors.textFaint} />
        </HubCard>
      )}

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
  kicker: { fontSize: 12, lineHeight: 16, letterSpacing: 0.8 },
  duo: { padding: 20 },
  duoTitle: { marginTop: 10, fontSize: 22, lineHeight: 27, textTransform: 'none', letterSpacing: 0 },
  duoSub: { marginTop: 6, lineHeight: 20 },
  duoButton: { marginTop: spacing.lg, alignSelf: 'stretch' },
  tiles: { flexDirection: 'row', gap: spacing.md },
  tile: { flex: 1, padding: spacing.lg, minHeight: 120, gap: 6 },
  tileTitle: { fontSize: 17, lineHeight: 22, textTransform: 'none', letterSpacing: 0 },
  cup: { flexDirection: 'row', alignItems: 'center', gap: 14, padding: spacing.lg, minHeight: 44 },
  cupTitle: { marginTop: 6, fontSize: 17, lineHeight: 22, textTransform: 'none', letterSpacing: 0 },
  cupSub: { marginTop: 4 },
  bar: { height: 12, borderRadius: 6 },
  error: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
});
