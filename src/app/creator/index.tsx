// Creator stats (0040): views, followers, GGs, comments and shares for my clips, in the last
// 7 / 30 / 90 days, with a daily views chart and my top clips. Contract: docs/CREATOR.md.
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import Svg, { Rect } from 'react-native-svg';
import { Button, EmptyState, ErrorState, ListRow, LoadingState, Screen, SectionHeader, SegmentedControl, Stat, Text } from '../../components/ui';
import { setHideFollowerCount, useCreatorStats, useFollowSummary } from '../../features/creator/api';
import { barHeights, changeLabel, shortDay, STAT_PERIODS, type StatPeriod, type TopClip } from '../../features/creator/logic';
import { formatCount, thumbnailFor } from '../../features/clips/logic';
import { clipFileUrl } from '../../features/clips/upload';
import { SwitchRow } from '../../features/notifications/PrefsParts';
import { Alert } from '../../lib/dialog';
import { errorMessage } from '../../lib/supabase';
import { useUserId } from '../../providers/AuthProvider';
import { designTokens, makeStyles, spacing, useTheme } from '../../theme';

const PERIOD_OPTIONS = STAT_PERIODS.map((p) => ({ value: String(p.value) as '7' | '30' | '90', label: p.label }));
const CHART_HEIGHT = 96;

function clipThumb(c: TopClip): string | null {
  if (c.platform === 'upload' && c.thumb) return clipFileUrl(c.thumb);
  return thumbnailFor({ platform: c.platform as never, video_id: c.video_id });
}

/** Daily views as thin bars (one per day). */
function ViewsChart({ daily }: { daily: { day: string; views: number }[] }) {
  const t = useTheme();
  const [width, setWidth] = useState(0);
  const heights = barHeights(daily);
  const n = Math.max(1, heights.length);
  const gap = n > 40 ? 1 : 3;
  const bar = width > 0 ? Math.max(1, (width - gap * (n - 1)) / n) : 0;
  const total = daily.reduce((sum, d) => sum + d.views, 0);
  return (
    <View
      onLayout={(e) => setWidth(Math.round(e.nativeEvent.layout.width))}
      accessible
      accessibilityLabel={`Views per day: ${total} in ${daily.length} days`}
    >
      <Svg width="100%" height={CHART_HEIGHT}>
        {width > 0
          ? heights.map((h, i) => {
              const barH = h > 0 ? Math.max(3, h * CHART_HEIGHT) : 2;
              return (
                <Rect
                  key={daily[i].day}
                  x={i * (bar + gap)}
                  y={CHART_HEIGHT - barH}
                  width={bar}
                  height={barH}
                  rx={Math.min(2, bar / 2)}
                  fill={h > 0 ? t.colors.primary : designTokens(t).track}
                />
              );
            })
          : null}
      </Svg>
      {daily.length > 1 ? (
        <View style={chartStyles.axis}>
          <Text variant="caption" muted>{shortDay(daily[0].day)}</Text>
          <Text variant="caption" muted>Today</Text>
        </View>
      ) : null}
    </View>
  );
}

const chartStyles = StyleSheet.create({
  axis: { flexDirection: 'row', justifyContent: 'space-between', marginTop: spacing.xs },
});

export default function CreatorStatsScreen() {
  const s = useStyles();
  const t = useTheme();
  const myId = useUserId();
  const [period, setPeriod] = useState<StatPeriod>(7);
  const { stats, error, loading, switching, refreshing, refresh } = useCreatorStats(period);
  const { summary: follow, set: setFollow } = useFollowSummary(myId ?? undefined);
  const [savingHide, setSavingHide] = useState(false);

  const toggleHide = async (hide: boolean) => {
    if (!follow || savingHide) return;
    const before = follow;
    setFollow({ ...before, hidden: hide });
    setSavingHide(true);
    try {
      await setHideFollowerCount(hide);
    } catch (e) {
      setFollow(before);
      Alert.alert("Couldn't save", errorMessage(e));
    } finally {
      setSavingHide(false);
    }
  };

  if (loading) {
    return (
      <Screen>
        <LoadingState />
      </Screen>
    );
  }
  if (!stats) {
    return (
      <Screen>
        <ErrorState message={error ?? "Couldn't load your stats."} onRetry={refresh} />
      </Screen>
    );
  }

  const days = stats.days;
  return (
    <Screen edges={['bottom']} padded={false}>
      <ScrollView
        contentContainerStyle={s.content}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} />}
      >
        <SegmentedControl
          value={String(period) as '7' | '30' | '90'}
          options={PERIOD_OPTIONS}
          onChange={(v) => setPeriod(Number(v) as StatPeriod)}
          fit
          accessibilityLabel="Period"
        />

        {stats.clips === 0 ? (
          <EmptyState
            icon="film-outline"
            title="No clips yet"
            message="Post a clip and its views, GGs, shares and new followers show up here."
            action={<Button title="Post a clip" icon="add" onPress={() => router.push('/clips/new')} />}
          />
        ) : (
          <View style={switching ? s.dim : undefined}>
            <View style={s.hero}>
              <Stat value={formatCount(stats.views_period)} label={stats.views_period === 1 ? 'View' : 'Views'} size="lg" />
              <Text variant="caption" muted>
                {formatCount(stats.views)} all time · {stats.clips} {stats.clips === 1 ? 'clip' : 'clips'}
                {stats.clips_period > 0 ? ` (${changeLabel(stats.clips_period, days)})` : ''}
              </Text>
            </View>
            <ViewsChart daily={stats.daily} />

            <View style={s.grid}>
              <View style={s.cell}>
                <Stat value={formatCount(stats.followers)} label={stats.followers === 1 ? 'Follower' : 'Followers'} />
                <Text variant="caption" muted>{changeLabel(stats.followers_period, days) ?? 'No new ones yet'}</Text>
              </View>
              <View style={s.cell}>
                <Stat value={formatCount(stats.ggs_period)} label="GGs" />
                <Text variant="caption" muted>{formatCount(stats.ggs)} all time</Text>
              </View>
              <View style={s.cell}>
                <Stat value={formatCount(stats.comments_period)} label={stats.comments_period === 1 ? 'Comment' : 'Comments'} />
                <Text variant="caption" muted>{formatCount(stats.comments)} all time</Text>
              </View>
              <View style={s.cell}>
                <Stat value={formatCount(stats.shares_period)} label={stats.shares_period === 1 ? 'Share' : 'Shares'} />
                <Text variant="caption" muted>Sent in chats</Text>
              </View>
            </View>

            <SectionHeader title="Top clips" />
            {stats.top_clips.map((c, i) => {
              const thumb = clipThumb(c);
              return (
                <ListRow
                  key={c.id}
                  flush
                  title={c.title}
                  subtitle={`${formatCount(c.views_period)} ${c.views_period === 1 ? 'view' : 'views'} · ${formatCount(c.gg_count)} GGs · ${formatCount(c.comment_count)} comments`}
                  leading={
                    <View style={s.thumb}>
                      <Ionicons name="film-outline" size={18} color={designTokens(t).primaryText} style={{ opacity: 0.6 }} />
                      {thumb ? <Image source={thumb} style={StyleSheet.absoluteFill} contentFit="cover" accessible={false} /> : null}
                    </View>
                  }
                  leadingWidth={72}
                  onPress={() => router.push({ pathname: '/clips/[id]', params: { id: c.id } })}
                  divider={i < stats.top_clips.length - 1 ? 'inset' : 'none'}
                />
              );
            })}
          </View>
        )}

        <SectionHeader title="Followers" />
        <ListRow
          flush
          icon="people-outline"
          title="Followers and following"
          subtitle={`${formatCount(stats.followers)} ${stats.followers === 1 ? 'follower' : 'followers'}${follow ? ` · following ${formatCount(follow.following)}` : ''}`}
          onPress={() => router.push('/creator/followers')}
          divider="none"
        />
        {follow ? (
          <SwitchRow
            icon="eye-off-outline"
            title="Hide my follower count"
            subtitle="Others won't see the number on your profile. You still can."
            value={follow.hidden}
            onValueChange={(v) => void toggleHide(v)}
            disabled={savingHide}
            divider={false}
          />
        ) : null}

        <Text variant="caption" muted style={s.footnote}>
          A view counts when someone watches your clip for 3 seconds, once a day per person. Your own views don&apos;t count.
        </Text>
      </ScrollView>
    </Screen>
  );
}

const useStyles = makeStyles((t) =>
  StyleSheet.create({
    content: { paddingHorizontal: spacing.gutter, paddingTop: spacing.md, paddingBottom: spacing.xxl, gap: spacing.md },
    dim: { opacity: 0.5 },
    hero: { marginTop: spacing.md, marginBottom: spacing.sm, gap: 2 },
    grid: { flexDirection: 'row', flexWrap: 'wrap', marginTop: spacing.lg, rowGap: spacing.lg },
    cell: { width: '50%', gap: 2, paddingRight: spacing.md },
    thumb: { width: 64, height: 36, borderRadius: Math.min(t.radius.sm, 6), overflow: 'hidden', backgroundColor: designTokens(t).track, alignItems: 'center', justifyContent: 'center' },
    footnote: { marginTop: spacing.lg },
  }),
);
