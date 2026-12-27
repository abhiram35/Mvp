import { Ionicons } from '@expo/vector-icons';
import { Pressable, StyleSheet, View } from 'react-native';
import { Text } from '../../components/ui';
import { COMMUNITY_KIND_LABELS, type CommunityPostKind } from '../../lib/types';
import { designTokens, ensureContrast, fontSize, makeStyles, type AppTheme } from '../../theme';

/**
 * Label colours, cached per theme. Labels are plain coloured text (no box behind them), so each
 * colour is nudged to ≥ 4.5:1 on the background and the raised surface.
 */
function tagColors(t: AppTheme) {
  const d = designTokens(t);
  const on = [t.colors.bg, d.surface.raised];
  return {
    question: ensureContrast(t.colors.info, on, 4.5),
    event: d.primaryText,
    take: t.colors.textMuted,
    news: ensureContrast(t.colors.danger, on, 4.5),
    solved: ensureContrast(t.colors.accent, on, 4.5),
    spoiler: ensureContrast(t.colors.warning, on, 4.5),
  };
}
const useTagColors = makeStyles(tagColors);

/**
 * The post type as a small coloured word: Question (info), Event (primary), Take (muted),
 * News (a red "live" dot and the word, like a broadcast ticker).
 * With `onPress` it is a button (the feed uses it to filter by type; never for News).
 */
export function KindTag({ kind, onPress, active }: { kind: CommunityPostKind; onPress?: () => void; active?: boolean }) {
  const s = useStyles();
  const color = useTagColors()[kind];
  const label = <Text style={[s.text, { color }, active && s.active]}>{COMMUNITY_KIND_LABELS[kind]}</Text>;
  if (kind === 'news') {
    return (
      <View style={s.row} accessibilityLabel="News">
        <View style={[s.dot, { backgroundColor: color }]} />
        {label}
      </View>
    );
  }
  if (!onPress) return label;
  return (
    <Pressable
      onPress={onPress}
      hitSlop={{ top: 12, bottom: 12, left: 8, right: 8 }}
      accessibilityRole="button"
      accessibilityLabel={active ? `Showing ${COMMUNITY_KIND_LABELS[kind]}s only` : `Show only ${COMMUNITY_KIND_LABELS[kind]}s`}
    >
      {label}
    </Pressable>
  );
}

/** Solved questions and the solution reply: a check and the word, in the accent colour. */
export function SolvedTag({ label = 'Solved' }: { label?: string }) {
  const s = useStyles();
  const color = useTagColors().solved;
  return (
    <View style={s.row}>
      <Ionicons name="checkmark-circle" size={13} color={color} />
      <Text style={[s.text, { color }]}>{label}</Text>
    </View>
  );
}

/** Posts marked as containing spoilers. */
export function SpoilerTag() {
  const s = useStyles();
  const color = useTagColors().spoiler;
  return (
    <View style={s.row}>
      <Ionicons name="eye-off-outline" size={13} color={color} />
      <Text style={[s.text, { color }]}>Spoiler</Text>
    </View>
  );
}

const useStyles = makeStyles((t) =>
  StyleSheet.create({
    row: { flexDirection: 'row', alignItems: 'center', gap: 3 },
    dot: { width: 6, height: 6, borderRadius: 3, marginRight: 1 },
    text: {
      fontFamily: t.fonts.heading,
      fontSize: fontSize.xs,
      lineHeight: fontSize.xs + 4,
      letterSpacing: Math.max(0.4, t.shape.headingLetterSpacing),
      textTransform: 'uppercase',
    },
    active: { textDecorationLine: 'underline' },
  }),
);
