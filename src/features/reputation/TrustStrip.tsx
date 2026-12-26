// Compact trust row for player cards: good-teammate score + level, then rank, region and languages.
// Reads colours from the theme only; `onPanel` is for use inside a dark hero band.
import { Ionicons } from '@expo/vector-icons';
import { View } from 'react-native';
import { Text, type IconName } from '../../components/ui';
import { spacing, useDesign, useTheme } from '../../theme';
import { trustSummary, type TrustInput } from './trust';

function Item({ icon, label, color }: { icon: IconName; label: string; color: string }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, flexShrink: 1 }}>
      <Ionicons name={icon} size={14} color={color} />
      <Text variant="caption" numberOfLines={1} style={{ color, flexShrink: 1 }}>
        {label}
      </Text>
    </View>
  );
}

export function TrustStrip({ onPanel, hideLevel, style, ...input }: TrustInput & { onPanel?: boolean; hideLevel?: boolean; style?: object }) {
  const t = useTheme();
  const d = useDesign();
  const sum = trustSummary(input);
  const muted = onPanel ? t.colors.onPanel : t.colors.textMuted;
  const strong = onPanel ? t.colors.onPanel : sum.tone === 'good' ? d.primaryText : t.colors.text;
  const lang = sum.languages.join(', ') + (sum.moreLanguages ? ` +${sum.moreLanguages}` : '');
  return (
    <View
      accessible
      accessibilityLabel={sum.a11y}
      style={[{ gap: spacing.xs, marginTop: spacing.xs }, style]}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, flexWrap: 'wrap' }}>
        <Item icon={sum.tone === 'good' ? 'shield-checkmark' : sum.tone === 'new' ? 'sparkles-outline' : 'shield-half-outline'} label={sum.score} color={strong} />
        {sum.level != null && !hideLevel ? <Item icon="trending-up-outline" label={`Lv ${sum.level}`} color={muted} /> : null}
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, flexWrap: 'wrap' }}>
        {sum.rank ? <Item icon="ribbon-outline" label={sum.rank} color={onPanel ? t.colors.onPanel : t.colors.text} /> : null}
        {sum.region ? <Item icon="globe-outline" label={sum.region} color={muted} /> : null}
        {lang ? <Item icon="language-outline" label={lang} color={muted} /> : null}
      </View>
    </View>
  );
}
