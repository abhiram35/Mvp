import { useState } from 'react';
import { Alert, KeyboardAvoidingView, Modal, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Avatar, Button, Card, EmptyState, ErrorState, LoadingState, Screen, SectionHeader, Text, TextField } from '../../components/ui';
import { approveChild, listMyChildren, requestChildDeletion, revokeChildConsent } from '../../features/age/api';
import { formatLinkCode, LINK_CODE_LENGTH, normalizeLinkCode, type Child } from '../../features/age/logic';
import { useLanguage, useT } from '../../lib/i18n';
import { useAsyncData } from '../../lib/hooks';
import { errorMessage } from '../../lib/supabase';
import { useAuth } from '../../providers/AuthProvider';
import { spacing, useTheme } from '../../theme';

/** Parent side of consent: approve a child with their code, turn access off, delete their account. */
export default function FamilyScreen() {
  const t = useTheme();
  const T = useT();
  const lang = useLanguage();
  const { age } = useAuth();
  const adult = age.band === 'adult';
  const children = useAsyncData(listMyChildren, [], { enabled: adult });
  const [code, setCode] = useState('');
  const [codeError, setCodeError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<Child | null>(null);
  const [typed, setTyped] = useState('');

  if (!adult) {
    return (
      <Screen edges={['bottom']}>
        <EmptyState icon="people-outline" title={T('parent.family.adultsOnly')} />
      </Screen>
    );
  }

  const run = async (key: string, action: () => Promise<void>, onError: (message: string) => void) => {
    setBusy(key);
    try {
      await action();
      await children.retry();
    } catch (e) {
      onError(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };
  const alertError = (message: string) => Alert.alert(T('common.somethingWrong'), message);

  const approve = () => {
    if (code.length !== LINK_CODE_LENGTH) {
      setCodeError(T('parent.family.codeShort'));
      return;
    }
    setCodeError(null);
    Alert.alert(T('parent.family.confirmTitle'), T('parent.family.confirmBody'), [
      { text: T('common.cancel'), style: 'cancel' },
      {
        text: T('parent.family.approve'),
        onPress: () =>
          void run(
            'approve',
            async () => {
              await approveChild(code);
              setCode('');
              Alert.alert(T('parent.family.approvedTitle'), T('parent.family.approvedBody'));
            },
            setCodeError,
          ),
      },
    ]);
  };

  const confirmRevoke = (child: Child) =>
    Alert.alert(T('parent.family.revokeTitle', { name: child.display_name }), T('parent.family.revokeBody'), [
      { text: T('common.cancel'), style: 'cancel' },
      {
        text: T('parent.family.revoke'),
        style: 'destructive',
        onPress: () => void run(child.child_id, () => revokeChildConsent(child.child_id), alertError),
      },
    ]);

  const closeDelete = () => {
    setDeleting(null);
    setTyped('');
  };
  const confirmDelete = () => {
    const child = deleting;
    if (!child) return;
    closeDelete();
    void run(
      child.child_id,
      async () => {
        await requestChildDeletion(child.child_id);
        Alert.alert(T('parent.family.deletedBody'));
      },
      alertError,
    );
  };
  const matches = !!deleting && typed.trim().toLowerCase() === deleting.username.toLowerCase();
  const since = (iso: string) => new Date(iso).toLocaleDateString(lang === 'hi' ? 'hi-IN' : undefined);

  return (
    <Screen scroll edges={['bottom']}>
      <Text muted style={styles.intro}>{T('parent.family.intro')}</Text>
      <TextField
        label={T('parent.family.codeLabel')}
        value={formatLinkCode(code)}
        onChangeText={(v) => setCode(normalizeLinkCode(v))}
        placeholder={T('parent.family.codePlaceholder')}
        autoCapitalize="characters"
        autoCorrect={false}
        autoComplete="off"
        error={codeError}
        accessibilityLabel={T('parent.family.codeLabel')}
        onSubmitEditing={approve}
        returnKeyType="done"
      />
      <Button title={T('parent.family.approve')} onPress={approve} loading={busy === 'approve'} />

      <SectionHeader title={T('parent.family.children')} />
      {children.data === null ? (
        children.error ? <ErrorState message={children.error} onRetry={() => void children.retry()} /> : <LoadingState />
      ) : children.data.length === 0 ? (
        <Text muted>{T('parent.family.none')}</Text>
      ) : (
        children.data.map((child) => (
          <Card key={child.child_id} style={styles.child}>
            <View style={styles.identity}>
              <Avatar uri={child.avatar_url} name={child.display_name} size={44} />
              <View style={{ flex: 1 }}>
                <Text variant="strong" numberOfLines={1}>{child.display_name}</Text>
                <Text variant="label" numberOfLines={1}>@{child.username}</Text>
                {child.revoked ? (
                  <Text variant="caption">{T('parent.family.off')}</Text>
                ) : child.granted_at ? (
                  <Text variant="caption">{T('parent.family.since', { date: since(child.granted_at) })}</Text>
                ) : null}
              </View>
            </View>
            {child.revoked ? null : (
              <Button title={T('parent.family.revoke')} variant="secondary" onCard loading={busy === child.child_id} onPress={() => confirmRevoke(child)} />
            )}
            <Button title={T('parent.family.delete')} variant="ghost" disabled={busy === child.child_id} onPress={() => setDeleting(child)} />
          </Card>
        ))
      )}

      {/* Strong confirm: the parent types the child's username. */}
      <Modal visible={!!deleting} animationType="slide" onRequestClose={closeDelete}>
        <SafeAreaView edges={['top', 'bottom']} style={{ flex: 1, backgroundColor: t.colors.bg }} accessibilityViewIsModal>
          <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
            <ScrollView contentContainerStyle={styles.confirm} keyboardShouldPersistTaps="handled">
              {deleting ? (
                <>
                  <Text variant="heading" accessibilityRole="header">{T('parent.family.deleteTitle', { name: deleting.display_name })}</Text>
                  <Text muted>{T('parent.family.deleteBody')}</Text>
                  <TextField
                    label={T('parent.family.deleteType', { username: deleting.username })}
                    value={typed}
                    onChangeText={setTyped}
                    autoCapitalize="none"
                    autoCorrect={false}
                    accessibilityLabel={T('parent.family.deleteType', { username: deleting.username })}
                  />
                  <Button title={T('parent.family.deleteConfirm')} variant="danger" disabled={!matches} onPress={confirmDelete} />
                  <Button title={T('common.cancel')} variant="secondary" onPress={closeDelete} />
                </>
              ) : null}
            </ScrollView>
          </KeyboardAvoidingView>
        </SafeAreaView>
      </Modal>
    </Screen>
  );
}

const styles = StyleSheet.create({
  intro: { marginTop: spacing.lg, marginBottom: spacing.xl },
  child: { gap: spacing.sm, marginBottom: spacing.md },
  identity: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  confirm: { padding: spacing.gutter, gap: spacing.md },
});
