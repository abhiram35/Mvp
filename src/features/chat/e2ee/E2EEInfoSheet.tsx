// "End-to-end encrypted" sheet for a chat: what it means, the safety number to compare with
// the other person, and "Mark as verified".
import { Ionicons } from '@expo/vector-icons';
import { Modal, Platform, Pressable, StyleSheet, Text as RNText, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button, IconButton, Text } from '../../../components/ui';
import { spacing, useDesign, useTheme } from '../../../theme';
import type { ChatE2EE } from './useChatE2EE';

export function E2EEInfoSheet({ visible, onClose, e2ee, name }: { visible: boolean; onClose: () => void; e2ee: ChatE2EE; name: string }) {
  const t = useTheme();
  const d = useDesign();
  const insets = useSafeAreaInsets();
  const groups = e2ee.safety ? e2ee.safety.split(' ') : [];
  const on = e2ee.mode === 'on';

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <View style={s.wrap}>
        <Pressable style={[StyleSheet.absoluteFill, s.backdrop]} onPress={onClose} accessibilityRole="button" accessibilityLabel="Close" />
        <View
          style={[s.sheet, { backgroundColor: t.colors.bg, borderTopLeftRadius: d.radius.sheet, borderTopRightRadius: d.radius.sheet, paddingBottom: Math.max(insets.bottom, spacing.lg) }]}
          accessibilityViewIsModal
        >
          <View style={s.head}>
            <Ionicons name={on ? 'lock-closed' : 'lock-open-outline'} size={20} color={on ? d.primaryText : t.colors.textMuted} />
            <Text variant="heading" style={{ flex: 1 }} accessibilityRole="header">
              {on ? 'End-to-end encrypted' : e2ee.mode === 'group' ? 'Group chat' : 'Not encrypted yet'}
            </Text>
            <IconButton icon="close" accessibilityLabel="Close" onPress={onClose} />
          </View>

          {on ? (
            <>
              <Text muted>
                Messages in this chat are locked on your phone and unlocked only on {name}&apos;s. Nobody else can read them, not even Vinq.
              </Text>
              <View style={[s.numbers, { backgroundColor: d.surface.raised, borderRadius: d.radius.control }]} accessible accessibilityLabel={`Safety number: ${groups.join(', ')}`}>
                {groups.map((g, i) => (
                  <RNText key={`${g}-${i}`} style={[s.group, { color: t.colors.text, fontFamily: Platform.select({ ios: 'Menlo', default: 'monospace' }) }]}>
                    {g}
                  </RNText>
                ))}
              </View>
              <Text variant="caption" muted>
                Compare this number with {name}, in person or on a call. If it matches on both phones, nobody is listening in.
              </Text>
              <Button
                title={e2ee.verified ? 'Verified' : 'Mark as verified'}
                icon={e2ee.verified ? 'shield-checkmark' : 'shield-outline'}
                variant={e2ee.verified ? 'secondary' : 'primary'}
                onPress={() => e2ee.setVerifiedNow(!e2ee.verified)}
                accessibilityLabel={e2ee.verified ? 'Verified. Tap to clear' : 'Mark as verified'}
              />
            </>
          ) : e2ee.mode === 'peer_missing' ? (
            <Text muted>
              {name} needs to update Vinq before your messages can be end-to-end encrypted. Until then, messages are protected on the way and on our servers.
            </Text>
          ) : e2ee.mode === 'group' ? (
            <Text muted>Group chats aren&apos;t end-to-end encrypted yet (coming next). They&apos;re protected on the way and on our servers.</Text>
          ) : (
            <Text muted>Couldn&apos;t set up encryption on this phone right now. Check your connection and open the chat again.</Text>
          )}

          <Text variant="caption" muted style={{ marginTop: spacing.sm }}>
            Your key stays on this phone. If you or {name} reinstall the app or change phones, older messages can&apos;t be read on the new phone.
          </Text>
        </View>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  wrap: { flex: 1, justifyContent: 'flex-end' },
  backdrop: { backgroundColor: 'rgba(0,0,0,0.5)' },
  sheet: { paddingHorizontal: spacing.lg, paddingTop: spacing.md, gap: spacing.md },
  head: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  numbers: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', padding: spacing.md, rowGap: spacing.sm },
  group: { width: '25%', textAlign: 'center', fontSize: 17, letterSpacing: 1 },
});
