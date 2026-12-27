// Keeps android:allowBackup="false" (app.json) when a library manifest says "true".
// react-native-compressor pulls in TAndroidLame, whose manifest sets allowBackup=true, and the
// manifest merger then fails. tools:replace tells the merger that our value wins.
const { AndroidConfig, withAndroidManifest } = require('expo/config-plugins');

module.exports = function withAllowBackupReplace(config) {
  return withAndroidManifest(config, (cfg) => {
    const manifest = AndroidConfig.Manifest.ensureToolsAvailable(cfg.modResults);
    const app = AndroidConfig.Manifest.getMainApplicationOrThrow(manifest);
    const existing = (app.$['tools:replace'] ?? '').split(',').map((s) => s.trim()).filter(Boolean);
    if (!existing.includes('android:allowBackup')) existing.push('android:allowBackup');
    app.$['tools:replace'] = existing.join(',');
    return cfg;
  });
};
