// Settings: only settings. Friends, Messages, Activity and Teams live where they're used
// (Me, the Community top bar, Scrims).
import * as Application from 'expo-application';
import { router } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Alert } from '../../lib/dialog';
import { Screen, SectionHeader, Text } from '../../components/ui';
import { useMyStatus } from '../../features/moderation/useMyStatus';
import { unregisterPush } from '../../features/notifications/push';
import { ActionRow } from '../../features/profile/ActionRow';
import { BUILD_SHA, downloadAndInstall, fetchLatestTestRelease, isUpdate, SELF_UPDATES, sizeLabel } from '../../features/updates/apkUpdate';
import { showCommunityGuidelines } from '../../features/safety/guidelines';
import { useT } from '../../lib/i18n';
import { openPrivacyPolicy, openTerms } from '../../lib/legalLinks';
import { RIOT_NOTICE, VALVE_NOTICE } from '../../lib/legalNotices';
import { openDiscord } from '../../lib/links';
import { errorMessage, supabase } from '../../lib/supabase';
import { useAuth, useUserId } from '../../providers/AuthProvider';
import { spacing, useTheme } from '../../theme';

export default function SettingsScreen() {
  const t = useTheme();
  const T = useT();
  const userId = useUserId();
  const { signOut } = useAuth();
  const { isModerator } = useMyStatus();
  const [deleting, setDeleting] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [checking, setChecking] = useState(false);
  const versionLabel = `${Application.nativeApplicationVersion ?? ''}${BUILD_SHA ? ` · test ${BUILD_SHA}` : ''}`;

  const checkUpdates = async () => {
    setChecking(true);
    try {
      const rel = await fetchLatestTestRelease();
      if (!isUpdate(rel, BUILD_SHA)) {
        Alert.alert("You're up to date", `This is the newest test build (${BUILD_SHA}).`);
        return;
      }
      Alert.alert('Update ready', `${rel.notes ? `What's new: ${rel.notes}\n\n` : ''}Download ${sizeLabel(rel.sizeBytes) || 'the update'} and install it now? Your account and data stay.`, [
        { text: 'Later', style: 'cancel' },
        {
          text: 'Update',
          onPress: () =>
            void downloadAndInstall(rel, () => undefined).catch((e: unknown) => Alert.alert("Couldn't update", errorMessage(e))),
        },
      ]);
    } catch (e) {
      Alert.alert("Couldn't check for updates", errorMessage(e));
    } finally {
      setChecking(false);
    }
  };

  const doSignOut = async () => {
    setSigningOut(true);
    try {
      // Delete this phone's push token while we still have a session (RLS). Never block sign-out on it.
      await Promise.race([unregisterPush(), new Promise((resolve) => setTimeout(resolve, 4000))]);
    } catch {
      // ignore
    } finally {
      await signOut();
    }
  };

  const confirmSignOut = () =>
    Alert.alert('Sign out?', undefined, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Sign out', style: 'destructive', onPress: () => void doSignOut() },
    ]);

  const deleteAccount = async () => {
    setDeleting(true);
    // Remove the avatar file through the Storage API (Supabase blocks deleting storage objects
    // with SQL, so the RPC can't do it). Best-effort.
    try {
      await supabase.storage.from('avatars').remove([`${userId}/avatar.jpg`]);
    } catch {
      // ignore: never block account deletion on storage cleanup
    }
    const { error: rpcError } = await supabase.rpc('delete_my_account');
    if (rpcError) {
      setDeleting(false);
      Alert.alert("Couldn't delete account", errorMessage(rpcError));
      return;
    }
    await doSignOut();
  };

  const confirmDelete = () =>
    Alert.alert('Delete account?', 'This permanently deletes your profile, games, friends, chats and posts.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Continue',
        style: 'destructive',
        onPress: () =>
          Alert.alert('Are you absolutely sure?', 'This cannot be undone.', [
            { text: 'Keep my account', style: 'cancel' },
            { text: 'Delete forever', style: 'destructive', onPress: () => void deleteAccount() },
          ]),
      },
    ]);

  return (
    <Screen scroll edges={['bottom']}>
      <SectionHeader title="Account & preferences" style={s.head} />
      <View>
        <ActionRow icon="person-circle-outline" label="Edit profile" onPress={() => router.push('/settings/edit-profile')} />
        <ActionRow icon="notifications-outline" label="Notifications" onPress={() => router.push('/settings/notifications')} />
        <ActionRow icon="color-palette-outline" label="Theme" value={t.name} onPress={() => router.push('/settings/theme')} last />
      </View>

      <SectionHeader title="Privacy & safety" style={s.head} />
      <View>
        <ActionRow icon="shield-outline" label={T('safety.title')} onPress={() => router.push('/settings/safety')} />
        <ActionRow icon="ban-outline" label="Blocked players" onPress={() => router.push('/settings/blocked')} last={!isModerator} />
        {isModerator ? <ActionRow icon="hammer-outline" label="Moderation" onPress={() => router.push('/moderation')} last /> : null}
      </View>

      <SectionHeader title="Help & feedback" style={s.head} />
      <View>
        <ActionRow icon="chatbox-ellipses-outline" label="Send feedback" onPress={() => router.push('/feedback')} />
        <ActionRow icon="logo-discord" label="Join our Discord" value="Suggestions" onPress={() => void openDiscord()} />
        <ActionRow icon="shield-checkmark-outline" label="Community guidelines" onPress={showCommunityGuidelines} last />
      </View>

      <SectionHeader title="About" style={s.head} />
      <View>
        <ActionRow
          icon="information-circle-outline"
          label={SELF_UPDATES ? (checking ? 'Checking for updates…' : 'Check for updates') : 'Version'}
          value={versionLabel}
          disabled={checking}
          onPress={() => (SELF_UPDATES ? void checkUpdates() : undefined)}
          last
        />
      </View>

      <SectionHeader title="Legal" style={s.head} />
      <View>
        <ActionRow icon="document-text-outline" label="Terms of service" onPress={() => void openTerms()} />
        <ActionRow icon="lock-closed-outline" label="Privacy policy" onPress={() => void openPrivacyPolicy()} last />
      </View>

      <View style={{ marginTop: spacing.xl }}>
        <ActionRow icon="log-out-outline" label={signingOut ? 'Signing out…' : 'Sign out'} disabled={signingOut} onPress={confirmSignOut} />
        <ActionRow icon="trash-outline" label={deleting ? 'Deleting…' : 'Delete account'} danger disabled={deleting} onPress={confirmDelete} last />
      </View>

      <Text variant="caption" style={{ marginTop: spacing.xl, marginBottom: spacing.lg }}>
        {RIOT_NOTICE} {VALVE_NOTICE}
      </Text>
    </Screen>
  );
}

const s = StyleSheet.create({
  head: { marginTop: spacing.xl, marginBottom: spacing.xs },
});
