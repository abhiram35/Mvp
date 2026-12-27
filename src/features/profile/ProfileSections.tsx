// The body of a profile under the header: Clips (grid), then three dropdowns —
// Games, Steam and Statistics — each with a summary and a small preview while closed.
import { Ionicons } from '@expo/vector-icons';
import { StyleSheet, View } from 'react-native';
import { Avatar, Text } from '../../components/ui';
import type { ProfileGame, SteamAccount } from '../../lib/types';
import { spacing, useTheme } from '../../theme';
import { ProfileClipsGrid, type useProfileClips } from '../clips/ProfileClips';
import { GameLogo } from '../games/GameLogo';
import { useGames } from '../games/useGames';
import { hasCs2Stats } from '../steam/cs2';
import { Cs2StatsPanel, cs2Summary } from '../steam/Cs2StatsPanel';
import { SteamCard } from '../steam/SteamCard';
import { DropdownSection } from './DropdownSection';
import { ProfileGamesList } from './ProfileGamesList';

/** Up to four game capsules, overlapping. */
function GameStack({ gameIds }: { gameIds: string[] }) {
  const t = useTheme();
  const { byId } = useGames();
  const shown = gameIds.slice(0, 4);
  return (
    <View style={s.stack}>
      {shown.map((id, i) => (
        <View key={id} style={[s.stackItem, { marginLeft: i === 0 ? 0 : -18, borderColor: t.colors.bg, zIndex: shown.length - i }]}>
          <GameLogo game={byId(id)} height={22} radius={5} />
        </View>
      ))}
    </View>
  );
}

export function ProfileSections({
  own,
  profileId,
  clips,
  games,
  gameIds,
  steam,
  steamError,
  onChanged,
}: {
  own: boolean;
  profileId: string;
  clips: ReturnType<typeof useProfileClips>;
  games: ProfileGame[];
  gameIds: Record<string, string>;
  steam: SteamAccount | null;
  steamError?: boolean;
  onChanged?: () => void;
}) {
  const t = useTheme();
  const showSteam = own || !!steam;
  const stats = steam && hasCs2Stats(steam.cs2_stats) ? steam.cs2_stats : null;
  const clipCount = clips.loaded ? `${clips.clips.length}${clips.hasMore ? '+' : ''}` : '';

  return (
    <View>
      <View style={s.clipsHead}>
        <Text variant="heading">Clips</Text>
        {clipCount && clipCount !== '0' ? (
          <Text variant="label" muted>
            {clipCount}
          </Text>
        ) : null}
      </View>
      <ProfileClipsGrid data={clips} own={own} />

      <View style={s.sections}>
        <DropdownSection
          first
          title="Games"
          icon="game-controller-outline"
          summary={
            games.length === 0
              ? own
                ? 'Add the games you play'
                : 'No games added yet'
              : `${games.length} ${games.length === 1 ? 'game' : 'games'}`
          }
          preview={games.length > 0 ? <GameStack gameIds={games.map((g) => g.game_id)} /> : null}
          testID="profile-games"
        >
          <ProfileGamesList games={games} gameIds={gameIds} own={own} profileId={own ? profileId : undefined} onChanged={onChanged} headless />
        </DropdownSection>

        {showSteam ? (
          <DropdownSection
            title="Steam"
            icon="logo-steam"
            summary={
              steam
                ? `${steam.persona_name ?? 'Steam player'} · ${steam.library_public ? `${steam.game_count} games` : 'library private'}`
                : steamError
                  ? "Couldn't load Steam"
                  : 'Link your Steam account'
            }
            preview={steam ? <Avatar uri={steam.avatar_url} name={steam.persona_name ?? 'Steam'} size={28} /> : null}
            testID="profile-steam"
          >
            <SteamCard
              account={steam}
              own={own}
              profileId={profileId}
              myGameIds={games.map((g) => g.game_id)}
              onChanged={onChanged}
              loadError={steamError}
              onRetry={onChanged}
              hideStats
              bare
            />
          </DropdownSection>
        ) : null}

        {stats || own ? (
          <DropdownSection
            title="Statistics"
            icon="analytics-outline"
            summary={stats ? cs2Summary(stats) : 'Game stats from your linked accounts'}
            preview={stats ? <Ionicons name="trending-up" size={20} color={t.colors.primary} /> : null}
            testID="profile-stats"
          >
            {stats ? (
              <Cs2StatsPanel stats={stats} />
            ) : (
              <Text muted>
                Counter-Strike 2 stats come from Steam: link Steam in the section above and play a match. More games are coming.
              </Text>
            )}
          </DropdownSection>
        ) : null}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  clipsHead: { flexDirection: 'row', alignItems: 'baseline', gap: spacing.sm, marginTop: spacing.xl, marginBottom: spacing.md },
  sections: { marginTop: spacing.xl },
  stack: { flexDirection: 'row', alignItems: 'center' },
  stackItem: { borderWidth: 2, borderRadius: 7, overflow: 'hidden' },
});
