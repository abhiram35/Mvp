import { StyleSheet, View } from 'react-native';
import { spacing, useDesign } from '../../theme';

/** Hairline divider. `inset` indents it from the left. `accent` is accepted and ignored (no accent rules). */
export function Divider({ inset = 0, spacing: gap = spacing.md }: { inset?: number; accent?: boolean; spacing?: number } = {}) {
  const d = useDesign();
  return <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: d.hairline, marginVertical: gap, marginLeft: inset }} />;
}
