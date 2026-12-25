// What stands in for content marked sensitive. Nothing of the content itself is rendered (no
// thumbnail, title or text), so there is nothing to see through or autoplay.
import { Ionicons } from '@expo/vector-icons';
import { Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { Text } from '../../components/ui';
import { useT } from '../../lib/i18n';
import type { Cover } from '../../lib/safety';
import { makeStyles, spacing, useTheme } from '../../theme';

export function SensitiveCover({
  cover,
  onReveal,
  onDark,
  style,
}: {
  cover: Exclude<Cover, 'shown'>;
  /** Omit where the surrounding row handles the tap. */
  onReveal?: () => void;
  /** Over the clips screen's near-black background: light ink whatever the theme. */
  onDark?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const t = useTheme();
  const T = useT();
  const s = useStyles();
  const ink = onDark ? { color: '#F2EFE8' } : null;
  const title = T('safety.sensitive.title');
  const hint = T(cover === 'locked' ? 'safety.sensitive.locked' : 'safety.sensitive.tap');
  const body = (
    <>
      <Ionicons name="eye-off-outline" size={28} color={onDark ? '#F2EFE8' : t.colors.textMuted} />
      <Text variant="strong" style={[s.text, ink]}>{title}</Text>
      <Text variant="label" style={[s.text, ink]}>{hint}</Text>
    </>
  );
  const box = [s.box, onDark ? s.boxDark : null, style];

  if (cover === 'locked' || !onReveal) {
    return (
      <View style={box} accessible accessibilityLabel={`${title}. ${hint}`}>
        {body}
      </View>
    );
  }
  return (
    <Pressable
      onPress={onReveal}
      accessibilityRole="button"
      accessibilityLabel={`${title}. ${hint}`}
      testID="sensitive-cover"
      style={({ pressed }) => [box, pressed && { opacity: 0.7 }]}
    >
      {body}
    </Pressable>
  );
}

const useStyles = makeStyles((t) =>
  StyleSheet.create({
    box: {
      minHeight: 96,
      alignItems: 'center',
      justifyContent: 'center',
      gap: spacing.xs,
      padding: spacing.lg,
      borderRadius: t.radius.lg,
      backgroundColor: t.colors.surfaceRaised,
    },
    boxDark: { backgroundColor: 'rgba(255,255,255,0.08)' },
    text: { textAlign: 'center' },
  }),
);
