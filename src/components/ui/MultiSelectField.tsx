import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import { FlatList, Modal, Pressable, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { spacing, useDesign, useTheme } from '../../theme';
import { Text } from './base';
import { Button } from './Button';
import { ListRow } from './rows';
import { IconButton } from './Screen';
import type { SelectOption } from './SelectField';

/**
 * A labelled field for picking several options: shows the picked ones; tapping opens a sheet with
 * check marks. `onChange` runs once, on Done, with the options in list order.
 */
export function MultiSelectField<T extends string>({
  label,
  values,
  options,
  onChange,
  placeholder = 'Choose',
  hint,
}: {
  label: string;
  values: readonly T[];
  options: readonly SelectOption<T>[];
  onChange: (values: T[]) => void;
  placeholder?: string;
  hint?: string;
}) {
  const t = useTheme();
  const d = useDesign();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<T[]>([]);
  const shown = options.filter((o) => values.includes(o.value)).map((o) => o.label).join(' · ');

  const start = () => {
    setDraft([...values]);
    setOpen(true);
  };
  const toggle = (v: T) => setDraft((cur) => (cur.includes(v) ? cur.filter((x) => x !== v) : [...cur, v]));
  const done = () => {
    onChange(options.map((o) => o.value).filter((v) => draft.includes(v)));
    setOpen(false);
  };

  return (
    <View style={s.wrap}>
      <Text variant="label" style={{ marginBottom: spacing.xs }}>
        {label}
      </Text>
      <Pressable
        onPress={start}
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${shown || placeholder}. Change`}
        style={({ pressed }) => [s.field, { backgroundColor: d.surface.raised, borderRadius: d.radius.control, opacity: pressed ? 0.7 : 1 }]}
      >
        <Text numberOfLines={2} style={{ flex: 1, color: shown ? t.colors.text : t.colors.textFaint }}>
          {shown || placeholder}
        </Text>
        <Ionicons name="chevron-down" size={18} color={t.colors.textFaint} />
      </Pressable>
      {hint ? (
        <Text variant="caption" style={{ marginTop: spacing.xs }}>
          {hint}
        </Text>
      ) : null}

      <Modal visible={open} animationType="slide" onRequestClose={() => setOpen(false)}>
        <SafeAreaView edges={['top', 'bottom']} style={{ flex: 1, backgroundColor: t.colors.bg }} accessibilityViewIsModal>
          <View style={s.header}>
            <Text variant="heading" accessibilityRole="header" style={{ flex: 1 }}>
              {label}
            </Text>
            <IconButton icon="close" accessibilityLabel="Close without saving" onPress={() => setOpen(false)} />
          </View>
          <FlatList
            data={options}
            keyExtractor={(o) => o.value}
            renderItem={({ item }) => {
              const on = draft.includes(item.value);
              return (
                <ListRow
                  title={item.label}
                  subtitle={item.description}
                  chevron={false}
                  trailing={<Ionicons name={on ? 'checkmark-circle' : 'ellipse-outline'} size={24} color={on ? t.colors.primary : t.colors.textFaint} />}
                  accessibilityLabel={`${item.label}${item.description ? `, ${item.description}` : ''}, ${on ? 'selected' : 'not selected'}`}
                  onPress={() => toggle(item.value)}
                />
              );
            }}
          />
          <View style={{ padding: spacing.lg }}>
            <Button title="Done" onPress={done} />
          </View>
        </SafeAreaView>
      </Modal>
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { marginBottom: spacing.lg },
  field: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 50, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: spacing.lg, paddingVertical: spacing.sm },
});
