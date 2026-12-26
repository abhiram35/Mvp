import { Text as RNText, View } from 'react-native';
import { fontSize, useTheme } from '../../theme';
import { displayLineHeight, Text } from './base';

// ── Stat, segment bar, live dot ─────────────────────────────────────────────
/** A big number over a small muted kicker label (squads joined, rating, clips). */
export function Stat({
  value,
  label,
  highlight,
  size = 'md',
  align = 'left',
}: {
  value: string;
  label: string;
  highlight?: boolean;
  size?: 'md' | 'lg';
  align?: 'left' | 'center';
}) {
  const t = useTheme();
  const px = size === 'lg' ? fontSize.hero : fontSize.xl;
  return (
    <View style={{ gap: 2, alignItems: align === 'center' ? 'center' : 'flex-start' }} accessible accessibilityLabel={`${value} ${label}`}>
      <RNText
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.7}
        style={{ fontFamily: t.fonts.display, fontSize: px, lineHeight: displayLineHeight(t, px), color: highlight ? t.colors.primary : t.colors.text }}
      >
        {value}
      </RNText>
      <Text variant="kicker" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
        {label}
      </Text>
    </View>
  );
}

/** Row of blocks: filled = taken slots / earned XP. */
export function SegmentBar({ filled, total, height = 8 }: { filled: number; total: number; height?: number }) {
  const t = useTheme();
  return (
    <View style={{ flexDirection: 'row', gap: 3 }} accessibilityLabel={`${filled} of ${total}`}>
      {Array.from({ length: total }, (_, i) => (
        <View key={i} style={{ flex: 1, minWidth: 8, height, borderRadius: height / 2, backgroundColor: i < filled ? t.colors.primary : t.colors.border }} />
      ))}
    </View>
  );
}

/** Online / live indicator, e.g. "Playing Valorant". */
export function LiveDot({ label, numberOfLines }: { label?: string; numberOfLines?: number }) {
  const t = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1 }}>
      <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: t.colors.accent }} />
      {label ? (
        <Text variant="label" numberOfLines={numberOfLines} style={{ color: t.colors.accent, flexShrink: 1 }}>
          {label}
        </Text>
      ) : null}
    </View>
  );
}

