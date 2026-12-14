import { useState } from 'react';
import { TextInput, View, type TextInputProps } from 'react-native';
import { fontSize, spacing, useDesign, useTheme } from '../../theme';
import { Text } from './base';

// ── TextField ───────────────────────────────────────────────────────────────
/** Tonal rounded input (14px radius, raised surface); a 2px primary edge shows on focus, danger on error. */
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
  // The focus ring is the one place a 2px edge appears: it marks the active input.
  const line = error ? t.colors.danger : focused ? t.colors.primary : 'transparent';
  return (
    <View style={{ marginBottom: spacing.lg }}>
      {label ? <Text variant="label" style={{ marginBottom: spacing.xs }}>{label}</Text> : null}
      <TextInput
        placeholderTextColor={t.colors.textFaint}
        selectionColor={t.colors.primary}
        cursorColor={t.colors.primary}
        style={[
          {
            backgroundColor: d.surface.raised,
            borderWidth: 2,
            borderColor: line,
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
      {error ? (
        <Text variant="caption" style={{ color: t.colors.danger, marginTop: spacing.xs }}>{error}</Text>
      ) : hint ? (
        <Text variant="caption" style={{ marginTop: spacing.xs }}>{hint}</Text>
      ) : null}
    </View>
  );
}

