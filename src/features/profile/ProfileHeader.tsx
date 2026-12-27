import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { Avatar, displayLineHeight, LevelRing, LiveDot, ringProgress, Text, type IconName } from '../../components/ui';
import { achievements } from '../arcade/achievements';
import { AchievementRow } from '../arcade/AchievementRow';
import { PressScale } from '../arcade/PressScale';
import { RankBadge } from '../arcade/RankBadge';
import { XpBar } from '../arcade/XpBar';
import { REGION_LABELS, type Game, type Profile } from '../../lib/types';
import { useFriendCount } from '../friends/count';
import { TrustStrip } from '../reputation/TrustStrip';
import { usePlayerStats } from '../reputation/api';
import { formatCount, ReputationDetails } from '../reputation/PlayerCard';
import { useFilteredText } from '../../lib/safety';
import { alpha, designTokens, ensureContrast, makeStyles, spacing, useTheme } from '../../theme';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "Nov 2026" from an ISO date, or null when it can't be parsed. */
function memberSince(iso: string): string | null {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return `${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}

/**
 * The player card, like a game's profile screen: avatar in an XP ring with an LV chip, name,
 * @username and region, what they're playing; the main rank as an emblem in its tier colour; the
 * level bar; stat tiles (games, friends, followers); actions; bio; achievement badges; praise;
 * when they joined. (Duo preferences aren't shown: they power matching.) Expects a padded Screen.
 */
export function ProfileHeader({
  profile,
  gamesCount,
  own,
  nowPlaying,
  rank,
  followers,
  clips,
  onFollowersPress,
  children,
}: {
  profile: Profile;
  gamesCount: number;
  /** Own profile: the avatar gets the highlight treatment and locked badges are shown too. */
  own?: boolean;
  /** The game profile_games.play_status marks 'playing' for this player, if any. */
  nowPlaying?: Game | null;
  /** "VALORANT · Diamond 2" (see mainRankLabel); shown as the rank emblem. */
  rank?: string | null;
  /** 0040: follower count; null/undefined = hidden or not available (no stat shown). */
  followers?: number | null;
  /** How many clips they've shared (null = not loaded); for badges. */
  clips?: number | null;
  /** Own profile: open the followers list. */
  onFollowersPress?: () => void;
  /** Optional actions rendered under the stats (e.g. Friend / Message buttons). */
  children?: ReactNode;
}) {
  const s = useStyles();
  const t = useTheme();
  const since = memberSince(profile.created_at);
  const clean = useFilteredText();
  const { stats } = usePlayerStats(profile.id);
  const friends = useFriendCount(profile.id, !!own);
  const level = stats?.level ?? null;
  const need = Math.max(1, stats?.xp_for_next ?? 50);
  const into = Math.max(0, Math.min(need, stats?.xp_into_level ?? 0));
  const badges = achievements({
    games: gamesCount,
    friends,
    followers: typeof followers === 'number' ? followers : null,
    clips: clips ?? null,
    level,
    rank: rank ?? null,
    solutions: stats ? stats.solutions : null,
    goodRatings: stats ? stats.positive_ratings : null,
  });

  return (
    <View style={s.wrap}>
      <View style={s.top}>
        {/* The XP ring (progress to the next level) and an LV chip. Until stats load, a ring in the
            background colour lifts the avatar off the cover art. */}
        <View style={[s.ring, { backgroundColor: t.colors.bg }]}>
          {level !== null ? (
            <LevelRing size={104} progress={ringProgress(into, need)} level={level} stroke={4}>
              <Avatar uri={profile.avatar_url} name={profile.display_name} size={90} highlight={own} />
            </LevelRing>
          ) : (
            <Avatar uri={profile.avatar_url} name={profile.display_name} size={90} highlight={own} />
          )}
        </View>
        <View style={s.names}>
          <Text variant="display" asTyped style={s.name} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.6} accessibilityRole="header">
            {profile.display_name}
          </Text>
          <Text variant="label" numberOfLines={1}>
            @{profile.username} · {REGION_LABELS[profile.region]}
          </Text>
          {nowPlaying ? (
            <View style={s.playing}>
              <LiveDot label={`Playing ${nowPlaying.name}`} numberOfLines={1} />
            </View>
          ) : null}
        </View>
      </View>

      {rank ? (
        <View style={s.rank}>
          <RankBadge label={rank} />
        </View>
      ) : null}
      <TrustStrip rank={null} stats={stats} hideLevel style={s.trust} />

      {level !== null ? (
        <View style={s.xp}>
          <XpBar level={level} into={into} need={need} />
        </View>
      ) : null}

      <View style={s.stats}>
        <StatTile icon="game-controller" color="#22D3EE" value={formatCount(gamesCount)} label={gamesCount === 1 ? 'Game' : 'Games'} />
        {friends !== null ? (
          <StatTile
            icon="people"
            color="#A78BFA"
            value={formatCount(friends)}
            label={friends === 1 ? 'Friend' : 'Friends'}
            onPress={own ? () => router.push('/friends') : undefined}
            a11y={`${friends} ${friends === 1 ? 'friend' : 'friends'}${own ? '. Open friends' : ''}`}
          />
        ) : stats ? (
          // Until the friend count can be read (database update 0024), keep the old stat.
          <StatTile icon="bulb" color="#34D399" value={formatCount(stats.solutions)} label={stats.solutions === 1 ? 'Solution' : 'Solutions'} />
        ) : null}
        {typeof followers === 'number' ? (
          <StatTile
            icon="heart"
            color="#F43F5E"
            value={formatCount(followers)}
            label={followers === 1 ? 'Follower' : 'Followers'}
            onPress={onFollowersPress}
            a11y={`${followers} ${followers === 1 ? 'follower' : 'followers'}${onFollowersPress ? '. Open followers' : ''}`}
          />
        ) : null}
      </View>

      {children ? <View style={s.actions}>{children}</View> : null}

      {profile.bio ? <Text style={s.bio}>{clean(profile.bio)}</Text> : null}

      <AchievementRow list={badges} own={own} />

      {/* Play style, mic, languages and play times aren't shown here: they power duo matching. */}

      <ReputationDetails stats={stats} hideLine />

      {since ? (
        <Text variant="caption" style={s.since}>
          Joined {since}
        </Text>
      ) : null}
    </View>
  );
}

/** One number in a tile: a coloured icon, the number big, the label small. */
function StatTile({
  icon,
  color,
  value,
  label,
  onPress,
  a11y,
}: {
  icon: IconName;
  color: string;
  value: string;
  label: string;
  onPress?: () => void;
  a11y?: string;
}) {
  const t = useTheme();
  const d = designTokens(t);
  const s = useStyles();
  const body = (
    <>
      <View style={[s.statIcon, { backgroundColor: alpha(color, t.dark ? 0.18 : 0.14) }]}>
        <Ionicons name={icon} size={16} color={ensureContrast(color, [d.surface.raised], 3)} />
      </View>
      <Text style={s.statValue}>{value}</Text>
      <Text variant="caption" style={s.statLabel} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7} maxFontSizeMultiplier={1.2}>
        {label}
      </Text>
    </>
  );
  if (!onPress) {
    return (
      <View style={{ flex: 1 }} accessible accessibilityLabel={a11y ?? `${value} ${label}`}>
        <View style={[s.statTile, { backgroundColor: d.surface.raised }]}>{body}</View>
      </View>
    );
  }
  return (
    <PressScale onPress={onPress} haptic="tick" containerStyle={{ flex: 1 }} accessibilityRole="button" accessibilityLabel={a11y ?? `${value} ${label}`} style={[s.statTile, { backgroundColor: d.surface.raised }]}>
      {body}
    </PressScale>
  );
}

const useStyles = makeStyles((t) =>
  StyleSheet.create({
    wrap: { paddingTop: spacing.lg, paddingBottom: spacing.lg, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: designTokens(t).hairline },
    top: { flexDirection: 'row', alignItems: 'center', marginTop: spacing.md },
    ring: { padding: 3, borderRadius: 999 },
    names: { marginLeft: spacing.lg, flex: 1, gap: 2 },
    name: { fontSize: 30, lineHeight: displayLineHeight(t, 30), color: t.colors.text },
    playing: { marginTop: spacing.xs },
    rank: { marginTop: spacing.lg },
    trust: { marginTop: spacing.md },
    xp: { marginTop: spacing.lg },
    stats: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.lg },
    statTile: { borderRadius: Math.min(16, t.look.card), borderWidth: 1, borderColor: designTokens(t).edge, paddingVertical: spacing.md, paddingHorizontal: spacing.md, gap: 4 },
    statIcon: { width: 28, height: 28, borderRadius: 8, alignItems: 'center', justifyContent: 'center', marginBottom: 2 },
    statValue: { fontFamily: t.fonts.heading, fontSize: 24, lineHeight: 28, color: t.colors.text },
    statLabel: { letterSpacing: 0.8, textTransform: 'uppercase', color: t.colors.textMuted },
    actions: { marginTop: spacing.lg },
    bio: { marginTop: spacing.lg },
    since: { marginTop: spacing.sm },
  }),
);
