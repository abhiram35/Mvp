// The soft cover behind the top of a profile: the player's main game art, faded into the
// background so the header text stays readable on every theme. Sits absolutely at the top of
// a padded Screen's scroll content (full-bleed through the gutter).
import { Image } from 'expo-image';
import { StyleSheet, View } from 'react-native';
import { GradientFill } from '../../components/ui';
import type { Game } from '../../lib/types';
import { spacing, useTheme } from '../../theme';
import { gameAccent } from '../space/accents';
import { tilePalette } from '../games/art';
import { useSteamArt } from '../games/steamArt';

export const COVER_HEIGHT = 230;

export function ProfileCover({ game, top = 0 }: { game: Game | undefined; top?: number }) {
  const t = useTheme();
  const steam = useSteamArt(game?.logo_url ? null : game?.steam_appid);
  const url = game?.logo_url ?? steam.url;
  const palette = tilePalette(game?.id ?? 'vinq');
  return (
    <View style={[s.wrap, { top, height: COVER_HEIGHT }]} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {url ? (
        <Image
          source={url}
          style={[StyleSheet.absoluteFill, { opacity: t.dark ? 0.9 : 0.4 }]}
          contentFit="cover"
          // Key art often carries the game's logo: blurred, it's a mood of colour and never
          // collides with the name and avatar on top.
          blurRadius={14}
          transition={250}
          cachePolicy="memory-disk"
          onError={game?.logo_url ? undefined : steam.onError}
          accessible={false}
        />
      ) : (
        <GradientFill from={palette.from} to={t.colors.bg} fromOpacity={t.dark ? 0.55 : 0.35} toOpacity={0} />
      )}
      {/* The game's colour washes over the art, so the card has the game's mood. */}
      <GradientFill from={gameAccent(game?.id) ?? t.colors.primary} to={t.look.second} fromOpacity={t.dark ? 0.5 : 0.18} toOpacity={0.12} />
      {/* Fade: a little at the top (under the title), fully into the background at the bottom. */}
      <View style={s.fadeTop}>
        <GradientFill from={t.colors.bg} to={t.colors.bg} fromOpacity={t.dark ? 0.45 : 0.75} toOpacity={0} direction="vertical" />
      </View>
      <View style={s.fadeBottom}>
        <GradientFill from={t.colors.bg} to={t.colors.bg} fromOpacity={0} toOpacity={1} direction="vertical" />
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { position: 'absolute', left: -spacing.gutter, right: -spacing.gutter, overflow: 'hidden' },
  fadeTop: { position: 'absolute', left: 0, right: 0, top: 0, height: 90 },
  fadeBottom: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 150 },
});
