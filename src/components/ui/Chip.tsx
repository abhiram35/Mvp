import { Ionicons } from '@expo/vector-icons';
import type { ReactNode } from 'react';
import { Pressable, Text as RNText, View, type ViewStyle } from 'react-native';
import { fontSize, mixHex, spacing, useDesign, useTheme } from '../../theme';
import type { IconName } from './base';

// ── Chip (selectable tag) ───────────────────────────────────────────────────
/**
 * Tonal tag, no border. Selected: ink-on-paper in light themes (with a primary tick in
 * Protocol), primary fill in dark themes. Pressable chips are ≥ 44pt tall to the touch.
 */
export function Chip({ label, selected, onPress, icon }: { label: string; selected?: boolean; onPress?: () => void; icon?: IconName }) {
  const t = useTheme();
  const d = useDesign();
  const fg = selected ? d.selected.fg : d.chip.fg;
  const content = (
    <View style={{ flexDirection: 'row', alignItems: 'center' }}>
      {icon ? <Ionicons name={icon} size={14} color={fg} style={{ marginRight: 4 }} /> : null}
      <RNText style={{ color: fg, fontSize: fontSize.sm, fontFamily: selected ? t.fonts.bodyBold : t.fonts.bodyMedium }}>{label}</RNText>
    </View>
  );
  const chipStyle: ViewStyle[] = [
    {
      paddingHorizontal: spacing.md,
      paddingVertical: 6,
      minHeight: 36,
      justifyContent: 'center',
      borderRadius: t.radius.pill,
      backgroundColor: d.chip.bg,
      overflow: 'hidden',
    },
    selected ? { backgroundColor: d.selected.bg } : {},
  ];
  const tick =
    selected && d.lang.corner === 'cut' ? <View pointerEvents="none" style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: 3, backgroundColor: t.colors.primary }} /> : null;
  if (!onPress) {
    return (
      <View style={chipStyle}>
        {content}
        {tick}
      </View>
    );
  }
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: !!selected }}
      onPress={onPress}
      hitSlop={{ top: 4, bottom: 4 }}
      style={({ pressed }) => [...chipStyle, pressed && !selected && { backgroundColor: mixHex(d.chip.bg, t.colors.text, 0.08) }]}
    >
      {content}
      {tick}
    </Pressable>
  );
}

/** Horizontal wrap of chips. */
export function ChipRow({ children }: { children: ReactNode }) {
  return <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>{children}</View>;
}

