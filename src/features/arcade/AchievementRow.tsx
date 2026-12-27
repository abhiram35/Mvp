// "Badges 4/9": unlocked badges in colour, locked ones as dashed outlines with a lock, in a row
// you can swipe. Tapping one says what it's for and what's left to unlock it.
import { ScrollView, StyleSheet, View } from 'react-native';
import { Text } from '../../components/ui';
import { Alert } from '../../lib/dialog';
import { fontSize, spacing, useDesign, useTheme } from '../../theme';
import type { Achievement } from './achievements';
import { Hex } from './Hex';
import { PressScale } from './PressScale';

export function AchievementRow({ list, own }: { list: Achievement[]; own?: boolean }) {
  const t = useTheme();
  const d = useDesign();
  const done = list.filter((a) => a.unlocked).length;
  const shown = own ? list : list.filter((a) => a.unlocked);
  if (shown.length === 0) return null;
  return (
    <View style={s.wrap}>
      <View style={s.head}>
        <Text variant="heading" accessibilityRole="header" style={s.title}>
          Badges
        </Text>
        <Text style={{ fontFamily: t.fonts.heading, color: d.primaryText, fontSize: fontSize.md }}>{`${done}/${list.length}`}</Text>
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.row}>
        {shown.map((a) => (
          <PressScale
            key={a.id}
            haptic="tick"
            onPress={() =>
              Alert.alert(
                a.unlocked ? `${a.title} unlocked` : a.title,
                a.unlocked ? a.goal + '.' : [a.goal + '.', a.remaining && own ? `${a.remaining} to go.` : null].filter(Boolean).join(' '),
              )
            }
            accessibilityRole="button"
            accessibilityLabel={`${a.title}. ${a.unlocked ? 'Unlocked' : 'Locked'}. ${a.goal}`}
            style={s.item}
          >
            <Hex size={58} color={a.color} icon={a.icon} locked={!a.unlocked} track={t.colors.textFaint} />
            <Text
              variant="caption"
              numberOfLines={2}
              style={[s.label, { color: a.unlocked ? t.colors.text : t.colors.textMuted, fontFamily: a.unlocked ? t.fonts.bodyBold : t.fonts.body }]}
            >
              {a.title}
            </Text>
          </PressScale>
        ))}
      </ScrollView>
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { marginTop: spacing.lg, gap: spacing.sm },
  head: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' },
  title: { fontSize: fontSize.lg },
  row: { gap: spacing.md, paddingRight: spacing.lg },
  item: { width: 68, alignItems: 'center', gap: 6 },
  label: { textAlign: 'center', fontSize: 11, lineHeight: 14 },
});
