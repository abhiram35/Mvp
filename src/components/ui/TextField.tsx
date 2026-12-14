import { useState } from 'react';
import { TextInput, View, type TextInputProps } from 'react-native';
import { fontSize, spacing, useDesign, useTheme } from '../../theme';
import { Text } from './base';

// ── TextField ───────────────────────────────────────────────────────────────
/** Tonal input with an underline that lights up in primary on focus (no boxed border). */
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
  const line = error ? t.colors.danger : focused ? t.colors.primary : t.colors.border;
  return (
    <View style={{ marginBottom: spacing.lg }}>
      {label ? <Text variant="label" style={{ marginBottom: spacing.xs }}>{label}</Text> : null}
      <TextInput
        placeholderTextColor={t.colors.textFaint}
        selectionColor={t.colors.primary}
        cursorColor={t.colors.primary}
        style={[
          {
            backgroundColor: t.colors.surface,
            borderBottomWidth: 2,
            borderBottomColor: line,
            borderTopLeftRadius: t.radius.md,
            borderTopRightRadius: t.radius.md,
            borderBottomLeftRadius: d.lang.corner === 'soft' ? t.radius.md : 0,
            borderBottomRightRadius: d.lang.corner === 'soft' ? t.radius.md : 0,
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

