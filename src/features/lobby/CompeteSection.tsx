// Compete section of the Play hub: the ways to play with a group, as big cards. Each card opens
// the existing stack screen (Scrims board, Cups, Lobbies / LFG board, My teams), so every old
// route keeps working and the back button returns here.
import { router } from 'expo-router';
import { RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { SectionHeader } from '../../components/ui';
import { useT } from '../../lib/i18n';
import { useLoader } from '../scrims/api';
import { spacing, useTheme } from '../../theme';
import { fetchModeCounts } from './api';
import { ModeCard } from './components';
import { modeSubtitlesT } from './logic';

export function CompeteSection() {
  const t = useTheme();
  const T = useT();
  const counts = useLoader(fetchModeCounts, 'mode-counts');
  const sub = modeSubtitlesT(T, counts.data);

  return (
    <ScrollView
      contentContainerStyle={s.content}
      refreshControl={
        <RefreshControl
          refreshing={counts.refreshing}
          onRefresh={() => void counts.refresh()}
          tintColor={t.colors.primary}
          colors={[t.colors.primary]}
          progressBackgroundColor={t.colors.surface}
        />
      }
    >
      <SectionHeader kicker={T('compete.kicker')} title={T('compete.title')} rule={false} />
      <View style={s.cards}>
        <ModeCard testID="mode-scrims" icon="flag-outline" title={T('compete.scrims')} subtitle={sub.scrims} live={(counts.data?.scrims ?? 0) > 0} onPress={() => router.push('/scrims')} />
        <ModeCard
          testID="mode-cups"
          icon="trophy-outline"
          title={T('compete.cups')}
          subtitle={sub.cups}
          live={(counts.data?.cups ?? 0) > 0}
          onPress={() => router.push({ pathname: '/scrims', params: { tab: 'tournaments' } })}
        />
        <ModeCard testID="mode-lobbies" icon="flash-outline" title={t.words.lobbies} subtitle={sub.lobbies} live={(counts.data?.lobbies ?? 0) > 0} onPress={() => router.push('/lfg')} />
        <ModeCard testID="mode-teams" icon="shield-half-outline" title={T('compete.teams')} subtitle={T('compete.teamsSub')} onPress={() => router.push('/teams')} />
      </View>
    </ScrollView>
  );
}

const s = StyleSheet.create({
  content: { paddingHorizontal: spacing.lg, paddingBottom: spacing.section + spacing.xl },
  cards: { gap: spacing.sm },
});
