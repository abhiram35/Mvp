import { useState } from 'react';
import { StyleSheet, TextInput, View, type TextInputProps } from 'react-native';
import { fontSize, spacing, useDesign, useTheme } from '../../theme';
import { Text } from './base';

// ── TextField ───────────────────────────────────────────────────────────────
/** An input on the raised surface with a thin edge; a primary ring shows on focus, danger on error. */
export function TextField({
  label,
  error,
  hint,
  style,
  onFocus,
  onBlur,
  ...rest
}: TextInputProps & { label?: string; error?: string | null; hint?: string }) {
  const t = useTheme();
  const d = useDesign();
  const [focused, setFocused] = useState(false);
  // A thin edge at rest; the active input (or one with an error) gets a second, coloured ring.
  const line = error ? t.colors.danger : focused ? t.colors.primary : null;
  return (
    <View style={{ marginBottom: spacing.lg }}>
      {label ? <Text variant="label" style={{ marginBottom: spacing.xs }}>{label}</Text> : null}
      <View>
        <TextInput
          placeholderTextColor={t.colors.textFaint}
          selectionColor={t.colors.primary}
          cursorColor={t.colors.primary}
          style={[
            {
              backgroundColor: d.surface.raised,
              borderWidth: 1,
              borderColor: d.edge,
              borderRadius: d.radius.control,
              paddingHorizontal: spacing.lg,
              paddingVertical: spacing.md,
              minHeight: 50,
              color: t.colors.text,
              fontFamily: t.fonts.body,
              fontSize: fontSize.md,
            },
            rest.multiline && { minHeight: 96, textAlignVertical: 'top' },
            style,
          ]}
          accessibilityLabel={label}
          onFocus={(e) => {
            setFocused(true);
            onFocus?.(e);
          }}
          onBlur={(e) => {
            setFocused(false);
            onBlur?.(e);
          }}
          {...rest}
        />
        {/* The ring lies on top of the input. Changing the input's own border or shadow on focus
            makes Android forget its padding, and the text jumps to the edge. */}
        {line ? <View pointerEvents="none" style={[StyleSheet.absoluteFill, { borderWidth: 2, borderColor: line, borderRadius: d.radius.control }]} /> : null}
      </View>
      {error ? (
        <Text variant="caption" style={{ color: t.colors.danger, marginTop: spacing.xs }}>{error}</Text>
      ) : hint ? (
        <Text variant="caption" style={{ marginTop: spacing.xs }}>{hint}</Text>
      ) : null}
    </View>
  );
}

