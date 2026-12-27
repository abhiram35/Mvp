import { StyleSheet, View } from 'react-native';
import { ThemeEmblem } from '../../components/fx';
import { Text, VinqMark } from '../../components/ui';
import { makeStyles, spacing } from '../../theme';

export const AUTH_TAGLINE = 'Find teammates who play like you. Leave the rage at the door.';

/** The auth screens' poster: the Vinq crest with the theme's scene beside it, over a giant "VINQ". */
export function AuthHero({ size = 96 }: { size?: number }) {
  const s = useStyles();
  return (
    <View style={s.wrap} accessible accessibilityRole="header" accessibilityLabel={`Vinq. ${AUTH_TAGLINE}`}>
      <View style={s.top}>
        <View style={{ zIndex: 1 }}>
          <VinqMark size={Math.round(size * 0.8)} />
        </View>
        <ThemeEmblem room={90} large />
      </View>
      <Text variant="display" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.5} style={[s.word, { fontSize: size, lineHeight: size * 1.02 }]}>
        VINQ
      </Text>
      <Text muted style={s.tagline}>{AUTH_TAGLINE}</Text>
    </View>
  );
}

const useStyles = makeStyles((t) =>
  StyleSheet.create({
    wrap: { alignItems: 'flex-start', marginBottom: spacing.xxl, gap: spacing.xs },
    top: { alignSelf: 'stretch', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    word: { alignSelf: 'stretch', color: t.colors.text, letterSpacing: t.id === 'ronin' ? 4 : 2, includeFontPadding: false },
    tagline: { maxWidth: 300 },
  }),
);
