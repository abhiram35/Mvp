import { Ionicons } from '@expo/vector-icons';
import type { ReactNode } from 'react';
import { Pressable, View, type ViewStyle } from 'react-native';
import { fontSize, mixHex, spacing, useDesign, useTheme } from '../../theme';
import { Text, type IconName } from './base';

// ── Chip (selectable tag) ───────────────────────────────────────────────────
/**
 * A pill on the raised surface, no border. Selected: ink-on-paper (text colour fill, bg colour
 * text), bold, on every theme. Pressable chips are 44pt tall to the touch (36 + slop).
 */
export function Chip({ label, selected, onPress, icon }: { label: string; selected?: boolean; onPress?: () => void; icon?: IconName }) {
  const t = useTheme();
  const d = useDesign();
  const fg = selected ? d.selected.fg : d.chip.fg;
  const content = (
    <View style={{ flexDirection: 'row', alignItems: 'center' }}>
      {icon ? <Ionicons name={icon} size={14} color={fg} style={{ marginRight: 4 }} /> : null}
      <Text variant="label" style={{ color: fg, fontSize: fontSize.sm, fontFamily: selected ? t.fonts.bodyBold : t.fonts.bodyMedium }}>
        {label}
      </Text>
    </View>
  );
  const chipStyle: ViewStyle[] = [
    {
      paddingHorizontal: spacing.md,
      paddingVertical: 6,
      minHeight: 36,
      justifyContent: 'center',
      borderRadius: d.radius.pill,
      backgroundColor: d.chip.bg,
      overflow: 'hidden',
    },
    selected ? { backgroundColor: d.selected.bg } : {},
  ];
  if (!onPress) return <View style={chipStyle}>{content}</View>;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: !!selected }}
      onPress={onPress}
      hitSlop={{ top: 4, bottom: 4 }}
      style={({ pressed }) => [...chipStyle, pressed && !selected && { backgroundColor: mixHex(d.chip.bg, t.colors.text, 0.08) }]}
    >
      {content}
    </Pressable>
  );
}

/** Horizontal wrap of chips. */
export function ChipRow({ children }: { children: ReactNode }) {
  return <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>{children}</View>;
}
