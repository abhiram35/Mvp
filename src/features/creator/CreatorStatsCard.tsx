// Your creator numbers on your own profile (never shown on anyone else's): this week's views,
// GGs and new followers with a small daily chart. Tap for the full Creator stats screen.
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';
import { Stat, Text } from '../../components/ui';
import { formatCount } from '../clips/logic';
import { designTokens, makeStyles, spacing, useDesign, useTheme } from '../../theme';
import type { CreatorStats } from './logic';
import { ViewsChart } from './ViewsChart';

export function CreatorStatsCard({ stats }: { stats: CreatorStats | null }) {
  const t = useTheme();
  const d = useDesign();
  const s = useStyles();
  const open = () => router.push('/creator');

  const label = stats
    ? `Creator stats, only you can see this. ${stats.views_period} views, ${stats.ggs_period} GGs and ${stats.followers_period} new followers this week. Open`
    : 'Creator stats, only you can see this. Open';

  return (
    <Pressable
      onPress={open}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [s.card, { backgroundColor: pressed ? d.surface.high : d.surface.raised, borderRadius: d.radius.card }]}
    >
      <View style={s.head}>
        <Ionicons name="stats-chart" size={16} color={d.primaryText} />
        <Text variant="strong" style={{ flex: 1 }}>
          Creator stats
        </Text>
        <View style={s.only}>
          <Ionicons name="lock-closed" size={11} color={t.colors.textMuted} />
          <Text variant="caption" muted>
            Only you
          </Text>
        </View>
        <Ionicons name="chevron-forward" size={18} color={t.colors.textMuted} />
      </View>

      {stats && stats.clips === 0 ? (
        <Text muted style={{ marginTop: spacing.sm }}>
          Post a clip to start seeing views, GGs and new followers here.
        </Text>
      ) : (
        <View style={s.body}>
          <View style={s.numbers}>
            <Stat value={formatCount(stats?.views_period ?? 0)} label="Views" />
            <Stat value={formatCount(stats?.ggs_period ?? 0)} label="GGs" />
            <Stat value={`+${formatCount(stats?.followers_period ?? 0)}`} label="Followers" />
          </View>
          <View style={s.chart}>
            {stats ? <ViewsChart daily={stats.daily} height={44} axis={false} /> : null}
            <Text variant="caption" muted style={{ textAlign: 'right' }}>
              This week
            </Text>
          </View>
        </View>
      )}
    </Pressable>
  );
}

const useStyles = makeStyles((t) =>
  StyleSheet.create({
    card: { padding: spacing.lg, marginTop: spacing.lg },
    head: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    only: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 3,
      paddingHorizontal: spacing.sm,
      paddingVertical: 2,
      borderRadius: 999,
      backgroundColor: designTokens(t).track,
    },
    body: { flexDirection: 'row', alignItems: 'flex-end', marginTop: spacing.md, gap: spacing.lg },
    numbers: { flexDirection: 'row', gap: spacing.lg },
    chart: { flex: 1, gap: 2 },
  }),
);
