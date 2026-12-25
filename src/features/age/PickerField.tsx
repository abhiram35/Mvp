import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import { FlatList, Modal, Pressable, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { IconButton, ListRow, Text } from '../../components/ui';
import { useT } from '../../lib/i18n';
import { spacing, useDesign, useTheme } from '../../theme';

export interface PickerOption {
  value: number;
  label: string;
}

/** A labelled field that opens a full list of options. Built from ListRow; no native picker dependency. */
export function PickerField({
  label,
  value,
  options,
  onChange,
  testID,
}: {
  label: string;
  value: number | null;
  options: readonly PickerOption[];
  onChange: (value: number) => void;
  testID?: string;
}) {
  const t = useTheme();
  const d = useDesign();
  const T = useT();
  const [open, setOpen] = useState(false);
  const shown = options.find((o) => o.value === value)?.label ?? T('age.choose');
  const close = () => setOpen(false);
  return (
    <View style={s.wrap}>
      <Text variant="label" style={{ marginBottom: spacing.xs }}>{label}</Text>
      <Pressable
        onPress={() => setOpen(true)}
        accessibilityRole="button"
        accessibilityLabel={T('age.pickerA11y', { label, value: shown })}
        testID={testID}
        style={({ pressed }) => [s.field, { backgroundColor: d.surface.raised, borderRadius: d.radius.control, opacity: pressed ? 0.7 : 1 }]}
      >
        <Text numberOfLines={1} style={{ flex: 1, color: value === null ? t.colors.textFaint : t.colors.text }}>{shown}</Text>
        <Ionicons name="chevron-down" size={18} color={t.colors.textFaint} />
      </Pressable>

      <Modal visible={open} animationType="slide" onRequestClose={close}>
        <SafeAreaView edges={['top', 'bottom']} style={{ flex: 1, backgroundColor: t.colors.bg }} accessibilityViewIsModal>
          <View style={s.header}>
            <Text variant="heading" accessibilityRole="header" style={{ flex: 1 }}>{label}</Text>
            <IconButton icon="close" accessibilityLabel={T('common.close')} onPress={close} />
          </View>
          <FlatList
            data={options}
            keyExtractor={(o) => String(o.value)}
            renderItem={({ item }) => (
              <ListRow
                title={item.label}
                chevron={false}
                highlight={item.value === value}
                onPress={() => {
                  onChange(item.value);
                  close();
                }}
              />
            )}
          />
        </SafeAreaView>
      </Modal>
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { flex: 1, marginBottom: spacing.lg },
  field: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 50, paddingHorizontal: spacing.lg },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: spacing.lg, paddingVertical: spacing.sm },
});
