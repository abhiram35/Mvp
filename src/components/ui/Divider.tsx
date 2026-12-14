import { StyleSheet, View } from 'react-native';
import { spacing, useDesign } from '../../theme';
import { AccentRule } from './decor';

/** Hairline divider. `inset` indents it from the left; `accent` uses the theme's AccentRule. */
export function Divider({ inset = 0, accent, spacing: gap = spacing.md }: { inset?: number; accent?: boolean; spacing?: number } = {}) {
  const d = useDesign();
  if (accent) return <AccentRule style={{ marginVertical: gap }} />;
  return <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: d.hairline, marginVertical: gap, marginLeft: inset }} />;
}

