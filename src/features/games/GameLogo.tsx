import { Image } from 'expo-image';
import { useState } from 'react';
import { StyleSheet, Text as RNText, View, type StyleProp, type ViewStyle } from 'react-native';
import { GradientFill } from '../../components/ui';
import type { Game } from '../../lib/types';
import { makeStyles, useTheme } from '../../theme';
import { tileLabel, tilePalette } from './art';
import { useSteamArt } from './steamArt';

/** Steam header art is 460×215. */
const ASPECT = 460 / 215;

/**
 * A game's art tile when there's no artwork we may show: the game's colours and a short
 * wordmark set in the theme's heading font. No logos or key art.
 */
export function GameArtTile({
  id,
  name,
  height,
  width,
  style,
}: {
  id: string | undefined;
  name: string | undefined;
  height: number;
  width: number;
  style?: StyleProp<ViewStyle>;
}) {
  const t = useTheme();
  const palette = tilePalette(id ?? name);
  const label = tileLabel(id, name);
  // Condensed heading fonts are ~0.6em wide per capital; keep the word inside ~84% of the tile.
  const size = Math.max(8, Math.min(height * 0.42, (width * 0.84) / (Math.max(label.length, 3) * 0.62)));
  return (
    <View style={[{ height, width, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' }, style]}>
      <GradientFill from={palette.from} to={palette.to} />
      {/* A soft sheen so the tile reads as art, not a button. */}
      <GradientFill from="#FFFFFF" to="#FFFFFF" fromOpacity={0.16} toOpacity={0} direction="vertical" />
      <RNText
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.6}
        style={{
          fontFamily: t.fonts.heading,
          fontSize: size,
          lineHeight: Math.round(size * 1.15),
          letterSpacing: label.length <= 5 ? size * 0.08 : 0.2,
          color: '#FFFFFF',
          textShadowColor: 'rgba(0,0,0,0.45)',
          textShadowOffset: { width: 0, height: 1 },
          textShadowRadius: 2,
          paddingHorizontal: 4,
        }}
      >
        {label}
      </RNText>
    </View>
  );
}

/**
 * Game artwork as a small wide capsule: a self-hosted logo, else Steam header art (looked up
 * when the usual address has none), else the game's art tile.
 */
export function GameLogo({ game, height = 28, radius }: { game: Game | undefined; height?: number; radius?: number }) {
  const s = useStyles();
  const steam = useSteamArt(game?.logo_url ? null : game?.steam_appid);
  const [failedLogo, setFailedLogo] = useState<string | null>(null);
  const logo = game?.logo_url && failedLogo !== game.logo_url ? game.logo_url : null;
  const url = logo ?? (game?.logo_url ? null : steam.url);
  const width = Math.round(height * ASPECT);
  const box = { height, width, ...(radius !== undefined ? { borderRadius: radius } : null) };

  if (!url) {
    return (
      <View style={[s.box, box]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <GameArtTile id={game?.id} name={game?.name} height={height} width={width} />
      </View>
    );
  }
  return (
    <Image
      source={url}
      style={[s.box, box]}
      contentFit="cover"
      transition={150}
      cachePolicy="memory-disk"
      recyclingKey={url}
      onError={() => (logo ? setFailedLogo(logo) : steam.onError())}
      accessible={false}
    />
  );
}

const useStyles = makeStyles((t) =>
  StyleSheet.create({
    box: {
      borderRadius: Math.min(t.radius.sm, 6),
      backgroundColor: t.colors.surfaceRaised,
      alignItems: 'center',
      justifyContent: 'center',
      overflow: 'hidden',
    },
  }),
);
