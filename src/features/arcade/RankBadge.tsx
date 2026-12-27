// The main game's rank as an emblem: a hexagon in the tier's colour (gold, diamond purple,
// immortal red…) with a glow on dark themes, the tier in its colour, the game above it.
import { View } from 'react-native';
import { Text } from '../../components/ui';
import { alpha, ensureContrast, fontSize, spacing, useTheme } from '../../theme';
import { Hex } from './Hex';
import { rankTier, splitRankLabel } from './rank';

export function RankBadge({ label }: { label: string | null | undefined }) {
  const t = useTheme();
  const parts = splitRankLabel(label);
  if (!parts) return null;
  const tier = rankTier(parts.rank);
  const color = tier?.color ?? t.colors.primary;
  const ink = ensureContrast(color, [t.colors.bg, t.colors.surface], 4.5);
  const icon = !tier ? 'ribbon' : tier.power >= 8 ? 'trophy' : tier.power >= 6 ? 'diamond' : tier.power >= 4 ? 'star' : 'shield';
  return (
    <View
      style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}
      accessible
      accessibilityLabel={`Rank: ${parts.game ? `${parts.game}, ` : ''}${parts.rank}`}
    >
      <View style={t.dark && tier ? { borderRadius: 24, boxShadow: `0 0 ${8 + tier.power * 2}px ${alpha(color, 0.55)}` } : null}>
        <Hex size={44} color={color} icon={icon} />
      </View>
      <View style={{ flexShrink: 1 }}>
        {parts.game ? (
          <Text variant="caption" numberOfLines={1} style={{ letterSpacing: 1, textTransform: 'uppercase' }}>
            {parts.game}
          </Text>
        ) : null}
        <Text numberOfLines={1} style={{ fontFamily: t.fonts.heading, fontSize: fontSize.lg, color: ink, letterSpacing: 0.4, textTransform: 'uppercase' }}>
          {parts.rank}
        </Text>
      </View>
    </View>
  );
}
