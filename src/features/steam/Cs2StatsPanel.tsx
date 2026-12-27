// Counter-Strike lifetime stats from Steam, shown in the profile's Statistics section.
import { StyleSheet, View } from 'react-native';
import { Stat, Text } from '../../components/ui';
import type { Cs2Stats } from '../../lib/types';
import { spacing } from '../../theme';
import { formatHours } from './api';
import { cs2Tiles } from './cs2';

export function Cs2StatsPanel({ stats }: { stats: Cs2Stats }) {
  return (
    <View style={s.wrap}>
      <Text variant="label">Counter-Strike 2 · lifetime</Text>
      <View style={s.grid}>
        {cs2Tiles(stats).map((tile) => (
          <View key={tile.label} style={s.cell}>
            <Stat value={tile.value} label={tile.label} />
          </View>
        ))}
      </View>
      <Text variant="caption" muted>
        From Steam: lifetime totals{stats.hours > 0 ? ` over ${formatHours(stats.hours)}` : ''}, which can include CS:GO matches. More games are coming.
      </Text>
    </View>
  );
}

/** Closed-header summary: "K/D 0.57 · 25% headshots". */
export function cs2Summary(stats: Cs2Stats): string {
  const tiles = cs2Tiles(stats);
  return `CS2 · K/D ${tiles[0].value} · ${tiles[1].value} headshots`;
}

const s = StyleSheet.create({
  wrap: { gap: spacing.md },
  grid: { flexDirection: 'row', flexWrap: 'wrap', rowGap: spacing.lg },
  cell: { width: '50%' },
});
