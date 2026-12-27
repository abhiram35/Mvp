import { Stack } from 'expo-router';
import { useState } from 'react';
import { Linking, Pressable, StyleSheet, View } from 'react-native';
import { Alert } from '../../lib/dialog';
import { Button, ErrorState, ListRow, LoadingState, Screen, SectionHeader, Text } from '../../components/ui';
import { SwitchRow, TimeStepper } from '../../features/notifications/PrefsParts';
import {
  PREF_GROUPS,
  deviceTimeZone,
  groupMutedCount,
  isMuted,
  quietSummary,
  setGroupMuted,
  setQuietEnabled,
  setTypeMuted,
  useNotificationPrefs,
  type PrefGroup,
} from '../../features/notifications/prefs';
import { canUsePush, getPushPermission, registerForPush } from '../../features/notifications/push';
import { useUserId } from '../../providers/AuthProvider';
import { spacing, useTheme } from '../../theme';

/** Notification settings: push master switch, per-type mutes, quiet hours. Every change saves at once. */
export default function NotificationSettingsScreen() {
  const t = useTheme();
  const me = useUserId();
  const { prefs, loading, loadError, saveError, update, reload, dismissError } = useNotificationPrefs();
  const [open, setOpen] = useState<string | null>(null);
  const deviceTz = deviceTimeZone();

  const header = <Stack.Screen options={{ title: 'Notifications' }} />;

  if (loading && !prefs) {
    return (
      <Screen edges={[]}>
        {header}
        <LoadingState />
      </Screen>
    );
  }
  if (!prefs) {
    return (
      <Screen edges={[]}>
        {header}
        <ErrorState message={loadError ?? 'Could not load your notification settings.'} onRetry={() => void reload()} />
      </Screen>
    );
  }

  const togglePush = async (on: boolean) => {
    if (on && canUsePush()) {
      const permission = await getPushPermission();
      if (permission === 'denied') {
        Alert.alert('Notifications are blocked', 'Allow notifications for Vinq in your phone settings to get pings.', [
          { text: 'Not now', style: 'cancel' },
          { text: 'Open settings', onPress: () => void Linking.openSettings() },
        ]);
      } else if (permission === 'undetermined') {
        void registerForPush(me, { askPermission: true });
      }
    }
    update((p) => ({ ...p, push_enabled: on }));
  };

  const quietOn = !!(prefs.quiet_start && prefs.quiet_end);

  return (
    <Screen scroll edges={['bottom']}>
      {header}
      <Text muted style={{ marginTop: spacing.lg }}>
        Choose what pings your phone. Everything still shows up in your notifications inbox.
      </Text>

      <SectionHeader index={1} kicker="Push" title="Notifications" />
      <SwitchRow
        icon="notifications-outline"
        title="Push notifications"
        subtitle={prefs.push_enabled ? 'On: you get pings on this phone' : 'Off: nothing pings your phone'}
        value={prefs.push_enabled}
        onValueChange={(v) => void togglePush(v)}
        testID="push-master"
      />

      {saveError ? (
        <Pressable onPress={dismissError} accessibilityRole="alert" accessibilityLabel={`${saveError}. Tap to dismiss`} style={styles.error}>
          <Text style={{ color: t.colors.danger }} accessibilityLiveRegion="polite">
            {saveError}
          </Text>
          <Text variant="caption">Your last change was not saved. Tap to dismiss.</Text>
        </Pressable>
      ) : null}

      <SectionHeader index={2} kicker="What pings you" title="Types" />
      {PREF_GROUPS.map((g) => (
        <GroupBlock
          key={g.key}
          group={g}
          expanded={open === g.key}
          onToggleOpen={() => setOpen(open === g.key ? null : g.key)}
          disabled={!prefs.push_enabled}
          muted={(type) => isMuted(prefs, type)}
          onMuteType={(type, muted) => update((p) => setTypeMuted(p, type, muted))}
          onMuteGroup={(muted) => update((p) => setGroupMuted(p, g, muted))}
          mutedCount={groupMutedCount(prefs, g)}
        />
      ))}
      <ListRow
        flush
        icon="shield-checkmark-outline"
        title="Moderation"
        subtitle="Warnings and account notices can't be muted."
        trailing={<Text variant="label">Always on</Text>}
        divider="none"
      />

      <SectionHeader index={3} kicker="Sleep well" title="Quiet hours" />
      <SwitchRow
        icon="moon-outline"
        title="Quiet hours"
        subtitle={quietOn ? `No pings ${quietSummary(prefs)}` : 'Pause pings during the hours you choose'}
        value={quietOn}
        onValueChange={(on) => update((p) => setQuietEnabled(p, on))}
        disabled={!prefs.push_enabled}
        divider={quietOn}
        testID="quiet-toggle"
      />
      {quietOn && prefs.quiet_start && prefs.quiet_end ? (
        <View>
          <TimeStepper label="From" value={prefs.quiet_start} onChange={(v) => update((p) => ({ ...p, quiet_start: v }))} />
          <TimeStepper label="Until" value={prefs.quiet_end} onChange={(v) => update((p) => ({ ...p, quiet_end: v }))} />
          <Text variant="caption" style={{ marginTop: spacing.xs }}>
            Time zone: {prefs.timezone}
          </Text>
          {prefs.timezone !== deviceTz ? (
            <Button
              title={`Use this phone's time zone (${deviceTz})`}
              variant="ghost"
              size="sm"
              onPress={() => update((p) => ({ ...p, timezone: deviceTz }))}
              style={{ marginTop: spacing.xs }}
            />
          ) : null}
        </View>
      ) : null}
    </Screen>
  );
}

function GroupBlock({
  group,
  expanded,
  onToggleOpen,
  disabled,
  muted,
  onMuteType,
  onMuteGroup,
  mutedCount,
}: {
  group: PrefGroup;
  expanded: boolean;
  onToggleOpen: () => void;
  disabled: boolean;
  muted: (type: string) => boolean;
  onMuteType: (type: string, muted: boolean) => void;
  onMuteGroup: (muted: boolean) => void;
  mutedCount: number;
}) {
  const single = group.types.length === 1;
  const only = group.types[0];
  if (single && only) {
    return (
      <SwitchRow
        title={group.title}
        subtitle={group.hint}
        value={!muted(only.type)}
        onValueChange={(on) => onMuteType(only.type, !on)}
        disabled={disabled}
        testID={`group-${group.key}`}
      />
    );
  }
  return (
    <View>
      <SwitchRow
        title={group.title}
        subtitle={mutedCount === 0 ? group.hint : `${group.hint} · ${mutedCount} muted`}
        value={mutedCount < group.types.length}
        onValueChange={(on) => onMuteGroup(!on)}
        disabled={disabled}
        divider={!expanded}
        testID={`group-${group.key}`}
      />
      <Pressable
        onPress={onToggleOpen}
        accessibilityRole="button"
        accessibilityState={{ expanded }}
        accessibilityLabel={`${expanded ? 'Hide' : 'Choose'} individual ${group.title} notifications`}
        style={styles.more}
      >
        <Text variant="label">{expanded ? 'Hide details' : 'Choose individually'}</Text>
      </Pressable>
      {expanded
        ? group.types.map((x, i) => (
            <View key={x.type} style={styles.indent}>
              <SwitchRow
                title={x.label}
                value={!muted(x.type)}
                onValueChange={(on) => onMuteType(x.type, !on)}
                disabled={disabled}
                divider={i < group.types.length - 1}
                testID={`type-${x.type}`}
              />
            </View>
          ))
        : null}
    </View>
  );
}

const styles = StyleSheet.create({
  error: { marginTop: spacing.md, gap: 2 },
  more: { minHeight: 44, justifyContent: 'center', paddingLeft: spacing.xs },
  indent: { paddingLeft: spacing.lg },
});
