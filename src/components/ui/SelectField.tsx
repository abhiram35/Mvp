import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import { FlatList, Modal, Pressable, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { spacing, useDesign, useTheme } from '../../theme';
import { Text } from './base';
import { ListRow } from './rows';
import { IconButton } from './Screen';

export interface SelectOption<T extends string> {
  value: T;
  label: string;
  /** Second line in the list (e.g. "Best ping from India"). */
  description?: string;
}

/**
 * A labelled dropdown: shows the chosen option; tapping opens the full list in a sheet.
 * `allLabel` adds a first "any" option that selects null.
 */
export function SelectField<T extends string>({
  label,
  value,
  options,
  onChange,
  allLabel,
  placeholder = 'Choose',
  hint,
  testID,
}: {
  label: string;
  value: T | null;
  options: readonly SelectOption<T>[];
  onChange: (value: T | null) => void;
  allLabel?: string;
  placeholder?: string;
  hint?: string;
  testID?: string;
}) {
  const t = useTheme();
  const d = useDesign();
  const [open, setOpen] = useState(false);
  const shown = value === null ? (allLabel ?? placeholder) : (options.find((o) => o.value === value)?.label ?? placeholder);
  const muted = value === null && !allLabel;
  const close = () => setOpen(false);
  const pick = (v: T | null) => {
    onChange(v);
    close();
  };
  const rows: { value: T | null; label: string; description?: string }[] = allLabel ? [{ value: null, label: allLabel }, ...options] : [...options];

  return (
    <View style={s.wrap}>
      <Text variant="label" style={{ marginBottom: spacing.xs }}>
        {label}
      </Text>
      <Pressable
        onPress={() => setOpen(true)}
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${shown}. Change`}
        testID={testID}
        style={({ pressed }) => [s.field, { backgroundColor: d.surface.raised, borderRadius: d.radius.control, opacity: pressed ? 0.7 : 1 }]}
      >
        <Text numberOfLines={1} style={{ flex: 1, color: muted ? t.colors.textFaint : t.colors.text }}>
          {shown}
        </Text>
        <Ionicons name="chevron-down" size={18} color={t.colors.textFaint} />
      </Pressable>
      {hint ? (
        <Text variant="caption" style={{ marginTop: spacing.xs }}>
          {hint}
        </Text>
      ) : null}

      <Modal visible={open} animationType="slide" onRequestClose={close}>
        <SafeAreaView edges={['top', 'bottom']} style={{ flex: 1, backgroundColor: t.colors.bg }} accessibilityViewIsModal>
          <View style={s.header}>
            <Text variant="heading" accessibilityRole="header" style={{ flex: 1 }}>
              {label}
            </Text>
            <IconButton icon="close" accessibilityLabel="Close" onPress={close} />
          </View>
          <FlatList
            data={rows}
            keyExtractor={(o) => String(o.value)}
            renderItem={({ item }) => (
              <ListRow
                title={item.label}
                subtitle={item.description}
                chevron={false}
                highlight={item.value === value}
                accessibilityLabel={`${item.label}${item.description ? `, ${item.description}` : ''}${item.value === value ? ', selected' : ''}`}
                onPress={() => pick(item.value)}
              />
            )}
          />
        </SafeAreaView>
      </Modal>
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { marginBottom: spacing.lg },
  field: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 50, paddingHorizontal: spacing.lg },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: spacing.lg, paddingVertical: spacing.sm },
});
