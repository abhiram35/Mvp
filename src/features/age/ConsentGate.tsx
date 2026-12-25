// What a teen waiting for (or refused) parental approval sees: the sheet after a blocked action,
// and a slim strip above the tab bar. Both lead to /parent-approval.
import { router } from 'expo-router';
import { useEffect, useSyncExternalStore } from 'react';
import { Modal, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button, ListRow, Text } from '../../components/ui';
import { closeConsentSheet, consentSheet, isConsentBlocked } from '../../lib/ageGate';
import { useT } from '../../lib/i18n';
import { useAuth, useUserId } from '../../providers/AuthProvider';
import { spacing, useDesign, useTheme } from '../../theme';

export function ConsentGateSheet() {
  const t = useTheme();
  const d = useDesign();
  const T = useT();
  const insets = useSafeAreaInsets();
  const { age, gate } = useAuth();
  const open = useSyncExternalStore(consentSheet.subscribe, consentSheet.get, consentSheet.get);
  const visible = open && gate === 'app' && isConsentBlocked(age);
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={closeConsentSheet}>
      <View style={s.fill}>
        <Pressable
          style={[StyleSheet.absoluteFill, { backgroundColor: t.colors.overlay }]}
          onPress={closeConsentSheet}
          accessibilityRole="button"
          accessibilityLabel={T('common.close')}
        />
        <View
          accessibilityViewIsModal
          style={[s.sheet, { backgroundColor: d.surface.raised, borderTopLeftRadius: d.radius.sheet, borderTopRightRadius: d.radius.sheet, paddingBottom: insets.bottom + spacing.lg }]}
        >
          <Text variant="heading" accessibilityRole="header">{T('parent.gate.title')}</Text>
          <Text style={{ color: t.colors.textMuted }}>{age.consent === 'revoked' ? T('parent.gate.revoked') : T('parent.gate.body')}</Text>
          <Button
            title={T('parent.gate.cta')}
            onPress={() => {
              closeConsentSheet();
              router.push('/parent-approval');
            }}
          />
          <Button title={T('parent.gate.later')} variant="ghost" onPress={closeConsentSheet} />
        </View>
      </View>
    </Modal>
  );
}

/** Players already sent to the approval screen in this app run. */
const introduced = new Set<string>();

export function ConsentBanner() {
  const d = useDesign();
  const T = useT();
  const { age } = useAuth();
  const userId = useUserId();
  const blocked = isConsentBlocked(age);

  useEffect(() => {
    if (!blocked || !userId || introduced.has(userId)) return;
    introduced.add(userId);
    router.push('/parent-approval');
  }, [blocked, userId]);

  if (!blocked) return null;
  const text = age.consent === 'revoked' ? T('parent.banner.revoked') : T('parent.banner.pending');
  return (
    <View style={{ backgroundColor: d.surface.raised }}>
      <ListRow
        icon="shield-checkmark-outline"
        title={text}
        titleLines={2}
        divider="none"
        onPress={() => router.push('/parent-approval')}
        accessibilityLabel={T('parent.banner.a11y', { text })}
      />
    </View>
  );
}

const s = StyleSheet.create({
  fill: { flex: 1, justifyContent: 'flex-end' },
  sheet: { padding: spacing.gutter, gap: spacing.md },
});
