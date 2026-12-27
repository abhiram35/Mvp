import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Avatar, displayLineHeight, LevelRing, LiveDot, ringProgress, Stat, Text } from '../../components/ui';
import { REGION_LABELS, type Game, type Profile } from '../../lib/types';
import { useFriendCount } from '../friends/count';
import { TrustStrip } from '../reputation/TrustStrip';
import { usePlayerStats } from '../reputation/api';
import { formatCount, ReputationDetails } from '../reputation/PlayerCard';
import { useFilteredText } from '../../lib/safety';
import { designTokens, fontSize, makeStyles, spacing, useTheme } from '../../theme';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "Nov 2026" from an ISO date, or null when it can't be parsed. */
function memberSince(iso: string): string | null {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return `${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}

/**
 * The player card, flat on the background (no panel band, no boxes): avatar, name, @username and
 * region, what they're playing; the trust line; numbers (games, friends, followers, level) with a thin
 * XP line; actions; bio; praise; when they joined. (Duo preferences aren't shown: they power matching.)
 * Expects to sit in a padded Screen.
 */
export function ProfileHeader({
  profile,
  gamesCount,
  own,
  nowPlaying,
  rank,
  followers,
  onFollowersPress,
  children,
}: {
  profile: Profile;
  gamesCount: number;
  /** Own profile: the avatar gets the highlight treatment. */
  own?: boolean;
  /** The game profile_games.play_status marks 'playing' for this player, if any. */
  nowPlaying?: Game | null;
  /** "VALORANT · Diamond 2" (see mainRankLabel); shown in the trust line. */
  rank?: string | null;
  /** 0040: follower count; null/undefined = hidden or not available (no stat shown). */
  followers?: number | null;
  /** Own profile: open the followers list. */
  onFollowersPress?: () => void;
  /** Optional actions rendered under the stats (e.g. Friend / Message buttons). */
  children?: ReactNode;
}) {
  const s = useStyles();
  const t = useTheme();
  const d = designTokens(t);
  const since = memberSince(profile.created_at);
  const clean = useFilteredText();
  const { stats } = usePlayerStats(profile.id);
  const friends = useFriendCount(profile.id, !!own);
  const level = stats?.level ?? null;
  const need = Math.max(1, stats?.xp_for_next ?? 50);
  const into = Math.max(0, Math.min(need, stats?.xp_into_level ?? 0));

  const friendsStat =
    friends !== null ? (
      <Stat value={formatCount(friends)} label={friends === 1 ? 'Friend' : 'Friends'} />
    ) : stats ? (
      // Until the friend count can be read (database update 0024), keep the old stat.
      <Stat value={formatCount(stats.solutions)} label={stats.solutions === 1 ? 'Solution' : 'Solutions'} />
    ) : null;

  return (
    <View style={s.wrap}>
      <View style={s.top}>
        {/* The XP ring (progress to the next level) and an LV chip, like a game's player card. Until
            stats load, a ring in the background colour lifts the avatar off the cover art. */}
        {level !== null ? (
          <View style={[s.ring, { backgroundColor: t.colors.bg }]}>
            <LevelRing size={96} progress={ringProgress(into, need)} level={level}>
              <Avatar uri={profile.avatar_url} name={profile.display_name} size={84} highlight={own} />
            </LevelRing>
          </View>
        ) : (
          <View style={[s.ring, { backgroundColor: t.colors.bg }]}>
            <Avatar uri={profile.avatar_url} name={profile.display_name} size={84} highlight={own} />
          </View>
        )}
        <View style={s.names}>
          <Text variant="display" style={s.name} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.6} accessibilityRole="header">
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

      <TrustStrip rank={rank} stats={stats} hideLevel style={s.trust} />

      <View style={s.stats}>
        <View style={s.statCell}>
          <Stat value={String(gamesCount)} label={gamesCount === 1 ? 'Game' : 'Games'} />
        </View>
        {friendsStat ? (
          own && friends !== null ? (
            <Pressable
              onPress={() => router.push('/friends')}
              accessibilityRole="button"
              accessibilityLabel={`${friends} ${friends === 1 ? 'friend' : 'friends'}. Open friends`}
              style={({ pressed }) => [s.statCell, pressed && { opacity: 0.7 }]}
            >
              {friendsStat}
            </Pressable>
          ) : (
            <View style={s.statCell}>{friendsStat}</View>
          )
        ) : null}
        {typeof followers === 'number' ? (
          onFollowersPress ? (
            <Pressable
              onPress={onFollowersPress}
              accessibilityRole="button"
              accessibilityLabel={`${followers} ${followers === 1 ? 'follower' : 'followers'}. Open followers`}
              style={({ pressed }) => [s.statCell, pressed && { opacity: 0.7 }]}
            >
              <Stat value={formatCount(followers)} label={followers === 1 ? 'Follower' : 'Followers'} />
            </Pressable>
          ) : (
            <View style={s.statCell}>
              <Stat value={formatCount(followers)} label={followers === 1 ? 'Follower' : 'Followers'} />
            </View>
          )
        ) : null}
        {level !== null ? (
          <View style={s.statCell} accessible accessibilityLabel={`Level ${level}. ${formatCount(need - into)} XP to level ${level + 1}.`}>
            <Stat value={String(level)} label="Level" />
            <View style={[s.xpTrack, { backgroundColor: d.track }]}>
              <View style={[s.xpFill, { width: `${Math.round((into / need) * 100)}%`, backgroundColor: t.colors.primary }]} />
            </View>
          </View>
        ) : null}
      </View>

      {children ? <View style={s.actions}>{children}</View> : null}

      {profile.bio ? <Text style={s.bio}>{clean(profile.bio)}</Text> : null}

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

const useStyles = makeStyles((t) =>
  StyleSheet.create({
    wrap: { paddingTop: spacing.lg, paddingBottom: spacing.lg, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: designTokens(t).hairline },
    top: { flexDirection: 'row', alignItems: 'center', marginTop: spacing.md },
    ring: { padding: 3, borderRadius: 999 },
    names: { marginLeft: spacing.lg, flex: 1, gap: 2 },
    name: { fontSize: fontSize.xxl, lineHeight: displayLineHeight(t, fontSize.xxl), color: t.colors.text },
    playing: { marginTop: spacing.xs },
    trust: { marginTop: spacing.md },
    stats: { flexDirection: 'row', marginTop: spacing.lg },
    statCell: { flex: 1, paddingRight: spacing.sm },
    xpTrack: { height: 3, borderRadius: 2, marginTop: spacing.xs, overflow: 'hidden', maxWidth: 96 },
    xpFill: { height: 3, borderRadius: 2 },
    actions: { marginTop: spacing.lg },
    bio: { marginTop: spacing.lg },
    since: { marginTop: spacing.sm },
  }),
);
