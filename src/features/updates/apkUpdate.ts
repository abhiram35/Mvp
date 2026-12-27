// In-app updates for the GitHub test APK: check the repo's latest "test-<sha>" pre-release,
// download its APK and hand it to Android's installer. Only in test builds made by
// .github/workflows/android-test-apk.yml (EXPO_PUBLIC_UPDATE_CHANNEL=github-test, which also adds
// the REQUEST_INSTALL_PACKAGES permission). Play / EAS builds get updates from the store instead.
import { Platform } from 'react-native';

export const UPDATE_REPO = 'abhiram35/Mvp';
const DOWNLOAD_PREFIX = `https://github.com/${UPDATE_REPO}/releases/download/`;

/** The commit this build was made from (7 characters), or null outside test builds. */
export const BUILD_SHA: string | null = (process.env.EXPO_PUBLIC_BUILD_SHA ?? '').trim().slice(0, 7) || null;

/** True in GitHub test APKs on Android: the app can update itself. */
export const SELF_UPDATES: boolean = Platform.OS === 'android' && process.env.EXPO_PUBLIC_UPDATE_CHANNEL === 'github-test' && !!BUILD_SHA;

export interface ApkRelease {
  tag: string;
  sha7: string;
  url: string;
  sizeBytes: number;
  publishedAt: string;
  notes: string | null;
}

type GhAsset = { name?: unknown; browser_download_url?: unknown; size?: unknown };
type GhRelease = { tag_name?: unknown; draft?: unknown; published_at?: unknown; body?: unknown; assets?: unknown };

/** Newest published "test-<sha7>" release with an .apk from this repo (GitHub lists newest first). */
export function pickLatestTestRelease(releases: unknown): ApkRelease | null {
  if (!Array.isArray(releases)) return null;
  const candidates: ApkRelease[] = [];
  for (const raw of releases as GhRelease[]) {
    if (!raw || typeof raw !== 'object' || raw.draft === true) continue;
    const tag = typeof raw.tag_name === 'string' ? raw.tag_name : '';
    const m = /^test-([0-9a-f]{7})$/.exec(tag);
    if (!m) continue;
    const assets = Array.isArray(raw.assets) ? (raw.assets as GhAsset[]) : [];
    const apk = assets.find((a) => typeof a.name === 'string' && a.name.endsWith('.apk') && typeof a.browser_download_url === 'string');
    const url = apk ? String(apk.browser_download_url) : '';
    // Only ever download from this repo's own release files.
    if (!url.startsWith(DOWNLOAD_PREFIX + tag + '/')) continue;
    candidates.push({
      tag,
      sha7: m[1],
      url,
      sizeBytes: typeof apk?.size === 'number' ? apk.size : 0,
      publishedAt: typeof raw.published_at === 'string' ? raw.published_at : '',
      notes: releaseNotes(typeof raw.body === 'string' ? raw.body : null),
    });
  }
  candidates.sort((a, b) => b.publishedAt.localeCompare(a.publishedAt));
  return candidates[0] ?? null;
}

/** The "What's new" line the workflow writes into the release notes. */
export function releaseNotes(body: string | null): string | null {
  if (!body) return null;
  const m = /What's new:\s*(.+)/i.exec(body);
  return m ? m[1].trim().slice(0, 140) : null;
}

export function isUpdate(release: ApkRelease | null, currentSha: string | null): release is ApkRelease {
  return !!release && !!currentSha && release.sha7 !== currentSha;
}

export function sizeLabel(bytes: number): string {
  if (!bytes) return '';
  return `${Math.round(bytes / (1024 * 1024))} MB`;
}

export async function fetchLatestTestRelease(): Promise<ApkRelease | null> {
  const res = await fetch(`https://api.github.com/repos/${UPDATE_REPO}/releases?per_page=10`, {
    headers: { Accept: 'application/vnd.github+json' },
  });
  if (!res.ok) throw new Error(res.status === 403 ? 'GitHub is busy. Try again in a few minutes.' : "Couldn't check for updates.");
  return pickLatestTestRelease(await res.json());
}

/** Downloads the APK (progress 0–1) and opens Android's installer. */
export async function downloadAndInstall(release: ApkRelease, onProgress: (p: number) => void): Promise<void> {
  if (!SELF_UPDATES) throw new Error('This build updates from the store.');
  // Loaded lazily: native modules only exist in builds that have them.
  const { File, Paths } = await import('expo-file-system');
  const IntentLauncher = await import('expo-intent-launcher');
  const dest = new File(Paths.cache, `vinq-update-${release.sha7}.apk`);
  const file = await File.downloadFileAsync(release.url, dest, {
    idempotent: true,
    onProgress: ({ bytesWritten, totalBytes }) => {
      const total = totalBytes > 0 ? totalBytes : release.sizeBytes;
      if (total > 0) onProgress(Math.min(1, bytesWritten / total));
    },
  });
  onProgress(1);
  await IntentLauncher.startActivityAsync('android.intent.action.VIEW', {
    data: file.contentUri,
    type: 'application/vnd.android.package-archive',
    flags: 1, // FLAG_GRANT_READ_URI_PERMISSION
  });
}
