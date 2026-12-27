// Vinq News in the Community feed (migration 0045, docs/NEWS.md): stories posted by the news bot as
// ordinary posts of kind 'news'. They look like any post, with three differences:
//   • a news mark (the game's colour, a newspaper) instead of a player's photo,
//   • a red NEWS tag with a dot, like a broadcast ticker,
//   • a "Read on <source>" row that opens the story in the in-app browser.
import { Ionicons } from '@expo/vector-icons';
import * as WebBrowser from 'expo-web-browser';
import { Pressable, StyleSheet, View } from 'react-native';
import { Text } from '../../components/ui';
import { isSafeExternalUrl, safeOpenUrl } from '../../lib/links';
import { contrast, designTokens, fontSize, makeStyles, spacing, useTheme } from '../../theme';
import { gameAccent } from '../space/accents';

/** Opens a news link (https only) in the in-app browser, or the system browser if that fails. */
export async function openNewsLink(url: string | null | undefined, toolbarColor?: string): Promise<boolean> {
  if (!isSafeExternalUrl(url)) return false;
  try {
    await WebBrowser.openBrowserAsync(url, { toolbarColor, showTitle: true, enableBarCollapsing: true });
    return true;
  } catch {
    return safeOpenUrl(url);
  }
}

/** "Steam" → "Read on Steam"; no source → "Read the full story". */
export function readOnLabel(source: string | null | undefined): string {
  const s = (source ?? '').trim();
  return s ? `Read on ${s}` : 'Read the full story';
}

/** The Vinq News "avatar": the game's colour with a newspaper on it. */
export function NewsMark({ gameId, size = 36 }: { gameId: string | null; size?: number }) {
  const t = useTheme();
  const bg = gameAccent(gameId) ?? t.colors.primary;
  const fg = contrast('#FFFFFF', bg) >= contrast('#0D0D0D', bg) ? '#FFFFFF' : '#0D0D0D';
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: t.shape.round ? size / 2 : t.radius.sm,
        backgroundColor: bg,
        alignItems: 'center',
        justifyContent: 'center',
      }}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <Ionicons name="newspaper" size={Math.round(size * 0.5)} color={fg} />
    </View>
  );
}

/** The link to the full story, under the summary. */
export function NewsSourceRow({ url, source }: { url: string; source: string | null | undefined }) {
  const t = useTheme();
  const s = useStyles();
  const d = designTokens(t);
  const label = readOnLabel(source);
  return (
    <Pressable
      onPress={() => void openNewsLink(url, t.colors.bg)}
      accessibilityRole="link"
      accessibilityLabel={label}
      accessibilityHint="Opens the story in the browser"
      style={({ pressed }) => [s.row, pressed && { opacity: 0.7 }]}
    >
      <Ionicons name="open-outline" size={16} color={d.primaryText} />
      <Text style={[s.label, { color: d.primaryText }]} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );
}

const useStyles = makeStyles((t) => {
  const d = designTokens(t);
  return StyleSheet.create({
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      minHeight: 44,
      marginTop: spacing.xs,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: d.hairline,
      alignSelf: 'stretch',
    },
    label: { fontFamily: t.fonts.bodyBold, fontSize: fontSize.sm },
  });
});
