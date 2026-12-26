import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { AngledEdge, Avatar, Card, Chip, ChipRow, displayLineHeight, Kicker, LiveDot, PanelFrame, Stat, Text } from '../../components/ui';
import { PLAY_STYLE_LABELS, PLAY_TIME_LABELS, REGION_LABELS, type Game, type Profile } from '../../lib/types';
import { useFriendCount } from '../friends/count';
import { TrustStrip } from '../reputation/TrustStrip';
import { usePlayerStats } from '../reputation/api';
import { formatCount, PanelLevel, ReputationDetails } from '../reputation/PlayerCard';
import { useFilteredText } from '../../lib/safety';
import { designTokens, makeStyles, spacing, useTheme } from '../../theme';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "Nov 2026" from an ISO date, or null when it can't be parsed. */
function memberSince(iso: string): string | null {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return `${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}

/**
 * The player card: a full-bleed hero band (panel + the theme's gradient, angled bottom edge in
 * Protocol, brackets / frame elsewhere) with avatar, display-size name, @username and region,
 * level + XP bar; then a divided stat strip (games, member since, friends), teammate rating
 * and praise badges, bio and preference chips. Expects to sit in a padded Screen.
 */
export function ProfileHeader({
  profile,
  gamesCount,
  own,
  nowPlaying,
  rank,
  children,
}: {
  profile: Profile;
  gamesCount: number;
  /** Own profile: the avatar gets the highlight treatment. */
  own?: boolean;
  /** The game profile_games.play_status marks 'playing' for this player, if any. */
  nowPlaying?: Game | null;
  /** "VALORANT · Diamond 2" (see mainRankLabel); shown in the trust row. */
  rank?: string | null;
  /** Optional actions rendered under the stats (e.g. Friend / Message buttons). */
  children?: ReactNode;
}) {
  const s = useStyles();
  const t = useTheme();
  const since = memberSince(profile.created_at);
  const clean = useFilteredText();
  const { stats } = usePlayerStats(profile.id);
  const friends = useFriendCount(profile.id, !!own);
  const angled = designTokens(t).lang.heroAngle > 0;
  return (
    <View style={s.wrap}>
      <Card variant="hero" style={s.band}>
        <Kicker tone="onPanel">{own ? 'Your player card' : 'Player card'}</Kicker>
        <View style={s.top}>
          <Avatar uri={profile.avatar_url} name={profile.display_name} size={72} highlight={own} backdrop={t.colors.panel} />
          <View style={s.names}>
            <Text variant="display" style={s.name} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.6} accessibilityRole="header">
              {profile.display_name}
            </Text>
            <Text variant="label" style={s.meta} numberOfLines={1}>
              @{profile.username} · {REGION_LABELS[profile.region]}
            </Text>
            {nowPlaying ? (
              <View style={s.playing}>
                <LiveDot label={`Playing ${nowPlaying.name}`} numberOfLines={1} />
              </View>
            ) : null}
          </View>
        </View>
        <TrustStrip onPanel rank={rank} region={profile.region} languages={profile.languages} stats={stats} />
        <PanelLevel stats={stats} />
        {angled ? <AngledEdge color={t.colors.bg} /> : <PanelFrame />}
      </Card>

      <View style={s.stats}>
        <View style={s.statCell}>
          <Stat value={String(gamesCount)} label={gamesCount === 1 ? 'Game' : 'Games'} highlight />
        </View>
        {since ? (
          <View style={[s.statCell, s.statRule]}>
            <Stat value={since} label="Member since" />
          </View>
        ) : null}
        {friends !== null ? (
          own ? (
            <Pressable
              onPress={() => router.push('/friends')}
              accessibilityRole="button"
              accessibilityLabel={`${friends} ${friends === 1 ? 'friend' : 'friends'}. Open friends`}
              style={({ pressed }) => [s.statCell, s.statRule, pressed && { opacity: 0.7 }]}
            >
              <Stat value={formatCount(friends)} label={friends === 1 ? 'Friend' : 'Friends'} />
            </Pressable>
          ) : (
            <View style={[s.statCell, s.statRule]}>
              <Stat value={formatCount(friends)} label={friends === 1 ? 'Friend' : 'Friends'} />
            </View>
          )
        ) : stats ? (
          // Until the friend count can be read (database update 0024), keep the old stat.
          <View style={[s.statCell, s.statRule]}>
            <Stat value={formatCount(stats.solutions)} label={stats.solutions === 1 ? 'Solution' : 'Solutions'} />
          </View>
        ) : null}
      </View>

      <ReputationDetails stats={stats} hideLine />

      {children ? <View style={{ marginTop: spacing.lg }}>{children}</View> : null}

      {profile.bio ? <Text style={{ marginTop: spacing.lg }}>{clean(profile.bio)}</Text> : null}

      <View style={{ marginTop: spacing.lg }}>
        <ChipRow>
          <Chip icon="trophy-outline" label={PLAY_STYLE_LABELS[profile.play_style]} />
          <Chip icon={profile.has_mic ? 'mic-outline' : 'mic-off-outline'} label={profile.has_mic ? 'Mic on' : 'No mic'} />
          {profile.languages.map((l) => (
            <Chip key={l} icon="language-outline" label={l} />
          ))}
          {profile.play_times.map((pt) => (
            <Chip key={pt} icon="time-outline" label={PLAY_TIME_LABELS[pt]} />
          ))}
        </ChipRow>
      </View>
    </View>
  );
}

const useStyles = makeStyles((t) =>
  StyleSheet.create({
    wrap: { paddingBottom: spacing.sm },
    // Full-bleed: cancels the Screen's horizontal padding.
    band: {
      marginHorizontal: -spacing.gutter,
      borderRadius: 0,
      paddingTop: spacing.xl,
      paddingHorizontal: spacing.gutter,
      paddingBottom: spacing.xl + designTokens(t).lang.heroAngle,
      gap: spacing.md,
    },
    top: { flexDirection: 'row', alignItems: 'center' },
    names: { marginLeft: spacing.lg, flex: 1 },
    name: { fontSize: 32, lineHeight: displayLineHeight(t, 32), color: t.colors.onPanel },
    meta: { color: t.colors.onPanel, opacity: 0.85, marginTop: spacing.xs },
    playing: { marginTop: spacing.xs },
    stats: {
      flexDirection: 'row',
      paddingVertical: spacing.lg,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: designTokens(t).hairline,
    },
    statCell: { flex: 1, paddingHorizontal: spacing.sm },
    statRule: { borderLeftWidth: StyleSheet.hairlineWidth, borderLeftColor: designTokens(t).hairline, paddingLeft: spacing.md },
  }),
);
