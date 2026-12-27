// A profile section that opens and closes (Games, Steam, Statistics). The closed header still
// says something useful: a one-line summary and a small preview (game art, Steam avatar…).
import { Ionicons } from '@expo/vector-icons';
import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Text, type IconName } from '../../components/ui';
import { designTokens, makeStyles, spacing, useTheme } from '../../theme';

export function DropdownSection({
  title,
  summary,
  icon,
  preview,
  defaultOpen = false,
  first,
  children,
  testID,
}: {
  title: string;
  /** One line under the title, shown open or closed ("14 games", "K/D 0.57 · 25% headshots"). */
  summary?: string | null;
  icon: IconName;
  /** Small visual on the right of the header (game art stack, avatar). Hidden while open. */
  preview?: ReactNode;
  defaultOpen?: boolean;
  /** No divider above the first section. */
  first?: boolean;
  children: ReactNode;
  testID?: string;
}) {
  const t = useTheme();
  const s = useStyles();
  const [open, setOpen] = useState(defaultOpen);
  return (
    <View style={[!first && s.divider]}>
      <Pressable
        onPress={() => setOpen((o) => !o)}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityLabel={summary ? `${title}, ${summary}` : title}
        accessibilityHint={open ? 'Collapses the section' : 'Expands the section'}
        testID={testID}
        style={({ pressed }) => [s.head, pressed && { opacity: 0.7 }]}
      >
        <Ionicons name={icon} size={22} color={t.colors.textMuted} />
        <View style={s.titles}>
          <Text variant="strong" numberOfLines={1}>
            {title}
          </Text>
          {summary ? (
            <Text variant="caption" muted numberOfLines={1}>
              {summary}
            </Text>
          ) : null}
        </View>
        {!open && preview ? <View style={s.preview}>{preview}</View> : null}
        <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={20} color={t.colors.textMuted} />
      </Pressable>
      {open ? <View style={s.body}>{children}</View> : null}
    </View>
  );
}

const useStyles = makeStyles((t) =>
  StyleSheet.create({
    divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: designTokens(t).hairline },
    head: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 64, paddingVertical: spacing.sm },
    titles: { flex: 1, gap: 2 },
    preview: { flexDirection: 'row', alignItems: 'center' },
    body: { paddingBottom: spacing.lg },
  }),
);
