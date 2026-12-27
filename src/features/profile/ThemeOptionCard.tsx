import { Ionicons } from '@expo/vector-icons';
import { Pressable, StyleSheet, Text as RNText, View } from 'react-native';
import { ThemeEmblem } from '../../components/fx';
import { GradientFill, StageLights, Text } from '../../components/ui';
import { THEMES, THEME_ORDER, fontSize, makeStyles, spacing, useTheme, type AppTheme, type ThemeId } from '../../theme';

/**
 * A mini rendering of ANY theme (built-in or custom) drawn from that theme's own values, with its
 * lights, its main button and its moving scene, so players see a look before switching.
 * `size="lg"` is the bigger version used for a freshly generated theme.
 */
export function ThemePreview({ theme: p, size = 'sm' }: { theme: AppTheme; size?: 'sm' | 'lg' }) {
  const s = useStyles();
  const lg = size === 'lg';
  const { look } = p;
  const caps = { letterSpacing: look.tracking, textTransform: look.uppercase ? 'uppercase' : 'none' } as const;
  const lean = (deg: number) => (look.skew ? { transform: [{ skewX: `${deg}deg` }] } : null);
  const button = Math.min(look.button, lg ? 24 : 18);
  return (
    <View
      style={[s.preview, lg && s.previewLg, { backgroundColor: p.colors.bg, borderRadius: Math.max(6, look.card - 4) }]}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <StageLights theme={p} />
      <View style={s.previewTop}>
        <View style={{ flex: 1, zIndex: 1 }}>
          <RNText style={{ fontFamily: p.fonts.display, fontSize: lg ? 56 : 40, lineHeight: lg ? 66 : 48, color: p.colors.text, ...caps }}>Ace</RNText>
          <RNText style={{ fontFamily: p.fonts.body, fontSize: fontSize.xs, color: p.colors.textMuted }}>
            5 {p.words.gg} · {p.words.squad}
          </RNText>
        </View>
        <ThemeEmblem theme={p} room={lg ? 120 : 90} large={lg} />
      </View>
      {lg ? (
        <View style={{ gap: 2 }}>
          <RNText style={{ fontFamily: p.fonts.heading, fontSize: fontSize.lg, color: p.colors.text, ...caps }}>
            {p.words.lobbies} · {p.words.community}
          </RNText>
          <RNText style={{ fontFamily: p.fonts.body, fontSize: fontSize.sm, lineHeight: 20, color: p.colors.text }}>
            Need two for ranked tonight. Chill comms, no rage.
          </RNText>
          <RNText style={{ fontFamily: p.fonts.body, fontSize: fontSize.xs, color: p.colors.textMuted }}>
            Posted 5 min ago
          </RNText>
        </View>
      ) : null}
      <View style={s.previewRow}>
        <View style={[s.sampleBtn, lg && s.sampleBtnLg, { backgroundColor: p.colors.primary, borderRadius: button }, lean(-look.skew)]}>
          {look.second !== p.colors.primary ? <GradientFill from={p.colors.primary} to={look.second} direction="horizontal" /> : null}
          <RNText style={[{ fontFamily: p.fonts.heading, fontSize: lg ? fontSize.md : fontSize.sm, color: p.colors.onPrimary, ...caps }, lean(look.skew)]}>
            {p.words.squadUp}
          </RNText>
        </View>
        {[p.colors.accent, p.colors.info, p.colors.warning].map((c) => (
          <View key={c} style={[s.dot, { backgroundColor: c }]} />
        ))}
      </View>
    </View>
  );
}

/**
 * A large tappable theme card: the previewed theme's mini preview, its name and vibe.
 * The card chrome (border, checkmark, "…" button) follows the ACTIVE theme.
 */
export function ThemeOptionCard({
  theme,
  id,
  selected,
  onPress,
  onMore,
}: {
  /** The theme to preview. Either this or a built-in `id`. */
  theme?: AppTheme;
  id?: ThemeId;
  selected: boolean;
  onPress: () => void;
  /** Shows a "…" button (and enables long-press) for rename / delete. */
  onMore?: () => void;
}) {
  const t = useTheme();
  const s = useStyles();
  const p = theme ?? (id && id in THEMES ? THEMES[id as keyof typeof THEMES] : THEMES.protocol);
  return (
    <Pressable
      onPress={onPress}
      onLongPress={onMore}
      accessibilityRole="radio"
      accessibilityState={{ selected, checked: selected }}
      accessibilityLabel={`${p.name} theme.${p.vibe ? ` ${p.vibe}` : ''}`}
      accessibilityHint={onMore ? 'Long press for rename and delete.' : undefined}
      style={({ pressed }) => [s.card, selected && { borderColor: t.colors.primary, borderWidth: 2 }, pressed && s.pressed]}
    >
      <ThemePreview theme={p} />

      <View style={s.info}>
        <View style={{ flex: 1 }}>
          <Text variant="heading" numberOfLines={1}>{p.name}</Text>
          {p.vibe ? <Text variant="label" style={{ marginTop: 2 }}>{p.vibe}</Text> : null}
        </View>
        {onMore ? (
          <Pressable
            onPress={onMore}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel={`Options for ${p.name}`}
            style={({ pressed }) => [s.more, pressed && s.pressed]}
          >
            <Ionicons name="ellipsis-horizontal" size={20} color={t.colors.textMuted} />
          </Pressable>
        ) : null}
        {selected ? (
          <View style={s.check}>
            <Ionicons name="checkmark" size={18} color={t.colors.onPrimary} />
          </View>
        ) : (
          <View style={s.checkEmpty} />
        )}
      </View>
    </Pressable>
  );
}

const useStyles = makeStyles((t) =>
  StyleSheet.create({
    card: {
      backgroundColor: t.colors.surface,
      borderWidth: 1,
      borderColor: t.colors.border,
      borderRadius: t.radius.lg,
      padding: spacing.md,
      gap: spacing.md,
    },
    pressed: { backgroundColor: t.colors.surfaceRaised },
    preview: { padding: spacing.lg, gap: spacing.md, overflow: 'hidden' },
    previewLg: { padding: spacing.xl, gap: spacing.lg },
    previewTop: { flexDirection: 'row', alignItems: 'center' },
    previewRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    sampleBtn: { paddingHorizontal: spacing.lg, paddingVertical: spacing.sm, overflow: 'hidden' },
    sampleBtnLg: { paddingHorizontal: spacing.xl, paddingVertical: spacing.md },
    dot: { width: 10, height: 10, borderRadius: 5 },
    info: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
    more: {
      width: 36,
      height: 36,
      borderRadius: t.shape.round ? 18 : t.radius.sm,
      alignItems: 'center',
      justifyContent: 'center',
    },
    check: {
      width: 28,
      height: 28,
      borderRadius: t.shape.round ? 14 : t.radius.sm,
      backgroundColor: t.colors.primary,
      alignItems: 'center',
      justifyContent: 'center',
    },
    checkEmpty: {
      width: 28,
      height: 28,
      borderRadius: t.shape.round ? 14 : t.radius.sm,
      borderWidth: 1,
      borderColor: t.colors.border,
    },
  }),
);

/** The built-in themes, stacked (onboarding and the "Built-in" section). Tapping one re-themes the app instantly. */
export function ThemePickerList({ themeId, onSelect }: { themeId: ThemeId; onSelect: (id: ThemeId) => void }) {
  return (
    <View style={{ gap: spacing.md }} accessibilityRole="radiogroup">
      {THEME_ORDER.map((id) => (
        <ThemeOptionCard key={id} theme={THEMES[id]} selected={themeId === id} onPress={() => onSelect(id)} />
      ))}
    </View>
  );
}
