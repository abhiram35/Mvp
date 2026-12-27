// Themed dialogs: a drop-in replacement for React Native's Alert (same call signature), drawn in
// the app's own style instead of the grey system box. Mount <DialogHost /> once inside
// ThemeProvider (src/app/_layout.tsx). Calls before the host is mounted fall back to the system
// Alert, so nothing is ever lost.
import { useEffect, useState } from 'react';
import { Alert as NativeAlert, Modal, Pressable, ScrollView, StyleSheet, View, type AlertButton, type AlertOptions } from 'react-native';
import { Button, Text } from '../components/ui';
import { spacing, useDesign, useTheme } from '../theme';

interface DialogRequest {
  id: number;
  title: string;
  message?: string;
  buttons: AlertButton[];
  options?: AlertOptions;
}

let nextId = 1;
let queue: DialogRequest[] = [];
const listeners = new Set<(q: DialogRequest[]) => void>();
let hostMounted = 0;

function emit() {
  listeners.forEach((l) => l(queue));
}

/** Same as React Native's Alert.alert(title, message?, buttons?, options?). */
function alert(title: string, message?: string, buttons?: AlertButton[], options?: AlertOptions): void {
  if (hostMounted === 0) {
    NativeAlert.alert(title, message, buttons, options);
    return;
  }
  const list = buttons && buttons.length > 0 ? buttons : [{ text: 'OK' }];
  queue = [...queue, { id: nextId++, title, message, buttons: list, options }];
  emit();
}

export const Alert = { alert };

function close(id: number) {
  queue = queue.filter((q) => q.id !== id);
  emit();
}

/** Renders the dialog at the front of the queue. One per app, inside ThemeProvider. */
export function DialogHost() {
  const t = useTheme();
  const d = useDesign();
  const [items, setItems] = useState<DialogRequest[]>(queue);

  useEffect(() => {
    hostMounted += 1;
    listeners.add(setItems);
    return () => {
      hostMounted -= 1;
      listeners.delete(setItems);
    };
  }, []);

  const current = items[0];
  if (!current) return null;

  const press = (b: AlertButton | undefined) => {
    close(current.id);
    // Let this dialog close first, so a follow-up Alert from onPress opens cleanly.
    if (b?.onPress) setTimeout(() => b.onPress?.(), 0);
  };
  const cancelButton = current.buttons.find((b) => b.style === 'cancel');
  const dismiss = () => {
    if (cancelButton) press(cancelButton);
    else if (current.options?.cancelable) {
      close(current.id);
      current.options.onDismiss?.();
    }
  };
  // Cancel first (left / bottom), the main action last, like the system dialog.
  const ordered = [...current.buttons].sort((a, b) => Number(b.style === 'cancel') - Number(a.style === 'cancel'));
  const stacked = ordered.length > 2 || ordered.some((b) => (b.text ?? '').length > 14);

  return (
    <Modal visible transparent animationType="fade" statusBarTranslucent onRequestClose={dismiss}>
      <Pressable style={[s.backdrop, { backgroundColor: 'rgba(0,0,0,0.6)' }]} onPress={dismiss} accessibilityLabel="Close" accessibilityRole="button">
        <Pressable
          style={[s.card, { backgroundColor: d.surface.raised, borderRadius: d.radius.card, borderWidth: 1, borderColor: d.edge }]}
          onPress={() => undefined}
          accessibilityViewIsModal
          accessibilityRole="alert"
        >
          <Text variant="heading" asTyped accessibilityRole="header">
            {current.title}
          </Text>
          {current.message ? (
            <ScrollView style={s.messageBox} contentContainerStyle={{ paddingBottom: spacing.xs }}>
              <Text style={{ color: t.colors.textMuted }}>{current.message}</Text>
            </ScrollView>
          ) : null}
          <View style={[s.buttons, stacked ? s.stacked : s.row]}>
            {(stacked ? [...ordered].reverse() : ordered).map((b, i) => (
              <Button
                key={`${b.text ?? 'ok'}-${i}`}
                title={b.text ?? 'OK'}
                size="sm"
                variant={b.style === 'destructive' ? 'danger' : b.style === 'cancel' ? 'secondary' : 'primary'}
                style={stacked ? undefined : { flex: 1 }}
                onPress={() => press(b)}
              />
            ))}
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const s = StyleSheet.create({
  backdrop: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.xl },
  card: { width: '100%', maxWidth: 420, padding: spacing.xl, gap: spacing.md },
  messageBox: { maxHeight: 420 },
  buttons: { marginTop: spacing.sm, gap: spacing.sm },
  row: { flexDirection: 'row' },
  stacked: { flexDirection: 'column' },
});
