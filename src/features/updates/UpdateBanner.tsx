import AsyncStorage from '@react-native-async-storage/async-storage';
import { Ionicons } from '@expo/vector-icons';
import { useEffect, useState } from 'react';
import { AppState, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button, IconButton, Text } from '../../components/ui';
import { spacing, useDesign, useTheme } from '../../theme';
import { BUILD_SHA, downloadAndInstall, fetchLatestTestRelease, isUpdate, SELF_UPDATES, sizeLabel, type ApkRelease } from './apkUpdate';

const DISMISS_KEY = 'gg.updateDismissed.v1';
const SNOOZE_MS = 12 * 3600_000;
const CHECK_EVERY_MS = 6 * 3600_000;

let lastCheck = 0;

/**
 * "Update ready" bar above the tabs in GitHub test builds: tap Update and the new APK downloads
 * and opens Android's installer. Later hides it for 12 hours. Renders nothing in other builds.
 */
export function UpdateBanner() {
  const t = useTheme();
  const d = useDesign();
  const [release, setRelease] = useState<ApkRelease | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [failed, setFailed] = useState<string | null>(null);

  useEffect(() => {
    if (!SELF_UPDATES) return;
    let active = true;
    const check = () => {
      if (Date.now() - lastCheck < CHECK_EVERY_MS) return;
      lastCheck = Date.now();
      void Promise.all([fetchLatestTestRelease().catch(() => null), AsyncStorage.getItem(DISMISS_KEY).catch(() => null)]).then(([rel, dismissed]) => {
        if (!active || !isUpdate(rel, BUILD_SHA)) return;
        const [tag, at] = (dismissed ?? '').split('|');
        if (tag === rel.tag && Date.now() - Number(at) < SNOOZE_MS) return;
        setRelease(rel);
      });
    };
    check();
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') check();
    });
    return () => {
      active = false;
      sub.remove();
    };
  }, []);

  if (!release) return null;

  const later = () => {
    void AsyncStorage.setItem(DISMISS_KEY, `${release.tag}|${Date.now()}`).catch(() => undefined);
    setRelease(null);
  };
  const update = () => {
    setFailed(null);
    setProgress(0);
    downloadAndInstall(release, setProgress)
      .then(() => setProgress(null))
      .catch((e: unknown) => {
        setProgress(null);
        setFailed(e instanceof Error && e.message ? e.message : "Couldn't download the update.");
      });
  };

  const size = sizeLabel(release.sizeBytes);
  const line = failed ?? (progress !== null ? `Downloading ${Math.round(progress * 100)}%…` : release.notes ? `What's new: ${release.notes}` : 'A new version of Vinq is ready.');

  return (
    <SafeAreaView edges={['top']} style={{ backgroundColor: t.colors.bg }}>
      <View style={[s.bar, { backgroundColor: d.surface.raised, borderRadius: d.radius.control }]} accessibilityRole="alert" accessibilityLiveRegion="polite">
        <Ionicons name="arrow-down-circle" size={22} color={t.colors.primary} />
        <View style={{ flex: 1 }}>
          <Text variant="strong" numberOfLines={1}>
            {`Update ready${size ? ` · ${size}` : ''}`}
          </Text>
          <Text variant="caption" numberOfLines={2} style={failed ? { color: t.colors.danger } : undefined}>
            {line}
          </Text>
          {progress !== null ? (
            <View style={[s.track, { backgroundColor: t.colors.border }]}>
              <View style={[s.fill, { width: `${Math.round(progress * 100)}%`, backgroundColor: t.colors.primary }]} />
            </View>
          ) : null}
        </View>
        {progress === null ? <Button title={failed ? 'Retry' : 'Update'} size="sm" onPress={update} /> : null}
        {progress === null ? <IconButton icon="close" accessibilityLabel="Later" color={t.colors.textMuted} onPress={later} /> : null}
      </View>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  bar: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginHorizontal: spacing.md, marginTop: spacing.xs, paddingLeft: spacing.md, paddingVertical: spacing.sm },
  track: { height: 4, borderRadius: 2, marginTop: spacing.xs, overflow: 'hidden' },
  fill: { height: 4, borderRadius: 2 },
});
