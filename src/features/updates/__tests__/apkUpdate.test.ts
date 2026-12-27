import { isUpdate, pickLatestTestRelease, releaseNotes, sizeLabel } from '../apkUpdate';

const rel = (sha: string, at: string, extra: Record<string, unknown> = {}) => ({
  tag_name: `test-${sha}`,
  draft: false,
  published_at: at,
  body: "What's new: Scrims: team counts, Challenge, ladder\n\nTest APK signed with the standard React Native test key.",
  assets: [{ name: `vinq-1.1.0-test-${sha}.apk`, size: 96 * 1024 * 1024, browser_download_url: `https://github.com/abhiram35/Mvp/releases/download/test-${sha}/vinq-1.1.0-test-${sha}.apk` }],
  ...extra,
});

describe('pickLatestTestRelease', () => {
  it('picks the newest test release with an APK', () => {
    const r = pickLatestTestRelease([rel('aaaaaaa', '2026-12-26T10:00:00Z'), rel('bbbbbbb', '2026-12-27T10:00:00Z')]);
    expect(r?.sha7).toBe('bbbbbbb');
    expect(r?.notes).toBe('Scrims: team counts, Challenge, ladder');
    expect(sizeLabel(r?.sizeBytes ?? 0)).toBe('96 MB');
  });
  it('ignores drafts, other tags and files from anywhere else', () => {
    expect(
      pickLatestTestRelease([
        rel('ccccccc', '2026-12-28T10:00:00Z', { draft: true }),
        { ...rel('ddddddd', '2026-12-28T11:00:00Z'), tag_name: 'v1.2.0' },
        rel('eeeeeee', '2026-12-28T12:00:00Z', { assets: [{ name: 'x.apk', size: 1, browser_download_url: 'https://evil.example/x.apk' }] }),
        rel('fffffff', '2026-12-20T10:00:00Z'),
      ])?.sha7,
    ).toBe('fffffff');
    expect(pickLatestTestRelease('nope')).toBeNull();
    expect(pickLatestTestRelease([])).toBeNull();
  });
});

describe('isUpdate', () => {
  it('is an update when the newest build is a different commit', () => {
    const r = pickLatestTestRelease([rel('bbbbbbb', '2026-12-27T10:00:00Z')]);
    expect(isUpdate(r, 'aaaaaaa')).toBe(true);
    expect(isUpdate(r, 'bbbbbbb')).toBe(false);
    expect(isUpdate(r, null)).toBe(false);
    expect(isUpdate(null, 'aaaaaaa')).toBe(false);
  });
  it('reads the What\u2019s new line', () => {
    expect(releaseNotes(null)).toBeNull();
    expect(releaseNotes('no notes here')).toBeNull();
  });
});
