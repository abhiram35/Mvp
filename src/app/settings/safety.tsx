import { Stack } from "expo-router";
import { useState } from "react";
import { Platform } from "react-native";
import {
  Button,
  Screen,
  SectionHeader,
  SegmentedControl,
  Text,
} from "../../components/ui";
import { SwitchRow } from "../../features/notifications/PrefsParts";
import {
  loadSafetyPrefs,
  saveSafetyPrefs,
  type SafetyChange,
} from "../../features/safety/prefs";
import { useT } from "../../lib/i18n";
import { useSafety, type DmPolicy } from "../../lib/safety";
import { errorMessage } from "../../lib/supabase";
import { useUserId } from "../../providers/AuthProvider";
import { spacing, useTheme } from "../../theme";

// Apple's App Store rules for user-generated content don't allow an in-app switch that turns on
// mature content, so iPhone keeps sensitive items covered (tap to view) with no global opt-in.
const SHOW_SENSITIVE_TOGGLE = Platform.OS !== "ios";

/** Settings → Safety & content. Every change saves at once. */
export default function SafetySettingsScreen() {
  const t = useTheme();
  const T = useT();
  const me = useUserId();
  const safety = useSafety();
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [retrying, setRetrying] = useState(false);

  // Until the saved values are known, changing one would overwrite the others with defaults.
  const disabled = !safety.loaded || saving;

  const save = async (change: SafetyChange) => {
    setSaving(true);
    setError(null);
    try {
      await saveSafetyPrefs(change);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  const retry = async () => {
    setRetrying(true);
    await loadSafetyPrefs(me).catch(() => undefined);
    setRetrying(false);
  };

  return (
    <Screen scroll edges={["bottom"]}>
      <Stack.Screen options={{ title: T("safety.title") }} />

      {safety.loaded ? null : (
        <>
          <Text
            muted
            style={{ marginTop: spacing.lg }}
            accessibilityLiveRegion="polite"
          >
            {T("safety.notLoaded")}
          </Text>
          <Button
            title={T("common.tryAgain")}
            variant="ghost"
            size="sm"
            onPress={() => void retry()}
            loading={retrying}
          />
        </>
      )}
      {error ? (
        <Text
          style={{ color: t.colors.danger, marginTop: spacing.lg }}
          accessibilityRole="alert"
          accessibilityLiveRegion="polite"
        >
          {error}
        </Text>
      ) : null}

      <SectionHeader index={1} title={T("safety.content")} />
      <SwitchRow
        icon="chatbox-ellipses-outline"
        title={T("safety.filter.title")}
        subtitle={T("safety.filter.body")}
        value={safety.filterLanguage}
        onValueChange={(v) => void save({ filterLanguage: v })}
        disabled={disabled}
        divider={SHOW_SENSITIVE_TOGGLE}
        testID="safety-filter"
      />
      {SHOW_SENSITIVE_TOGGLE ? (
        <SwitchRow
          icon="eye-off-outline"
          title={T("safety.showSensitive.title")}
          subtitle={T(
            safety.sensitiveLocked
              ? "safety.showSensitive.teen"
              : "safety.showSensitive.body",
          )}
          value={safety.showSensitive}
          onValueChange={(v) => void save({ showSensitive: v })}
          disabled={disabled || safety.sensitiveLocked}
          divider={false}
          testID="safety-sensitive"
        />
      ) : null}

      <SectionHeader index={2} title={T("safety.dm.title")} />
      <SegmentedControl<DmPolicy>
        variant="pill"
        accessibilityLabel={T("safety.dm.title")}
        value={safety.dmPolicy}
        options={[
          { value: "everyone", label: T("safety.dm.everyone") },
          { value: "friends", label: T("safety.dm.friends") },
        ]}
        onChange={(v) => {
          if (!disabled && v !== safety.dmPolicy) void save({ dmPolicy: v });
        }}
        style={disabled ? { opacity: 0.5 } : undefined}
      />
      <Text variant="caption" style={{ marginTop: spacing.sm }}>
        {T("safety.dm.body")}
      </Text>
    </Screen>
  );
}
