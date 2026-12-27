# Vinq Android beta

How to build a real, installable Vinq app (no Expo Go) and get it to testers.

| You want to… | Use |
| --- | --- |
| Give testers an app to install directly | **Android build → preview** (APK) |
| Upload to Google Play closed testing | **Android build → production** (AAB) |
| Ship a JS fix to phones that already have the app | **Android update** |
| Try the app now, with no Expo account | **Android test APK** (signed with the standard test key; you and a few friends only) |

Builds run on Expo's cloud build service (EAS) and are started from GitHub → **Actions**.
Expo creates and keeps the app's signing key on the first build; it never passes through
GitHub or this repository.

## Quick test APK (no accounts needed)

GitHub → **Actions → Android test APK → Run workflow**. It builds on GitHub in about 20 minutes and
attaches the `.apk` to a GitHub pre-release (public download link) unless you untick *publish*.
It talks to Supabase directly unless the `VINQ_API_URL` secret is set, so testers on Jio, Airtel or ACT
need Private DNS `dns.google` (Settings → Network & internet → Private DNS) until the relay is live.
Moving from this build to the EAS or Play build needs one uninstall, because the signing key differs.

## One-time setup

### 1. Expo account and token

1. Create a free account at https://expo.dev.
2. Account settings → **Access tokens** → **Create token**.
3. GitHub repo → **Settings → Secrets and variables → Actions → New repository secret**:
   name `EXPO_TOKEN`, value = the token. Never paste it in chat or commit it.

### 2. EAS project ID (recommended)

Create a project named `vinq` on expo.dev and put its ID in `app.json`:

```json
"owner": "<your Expo username>",
"extra": { "eas": { "projectId": "<project id>" } },
"updates": { "url": "https://u.expo.dev/<project id>", ... }
```

If you skip this, the first **Android build** run links the project by itself, but
**Android update** needs the ID in `app.json`.

### 3. Server address and key

| Secret | Value |
| --- | --- |
| `VINQ_API_URL` | The Cloudflare relay URL from `relay/README.md`, e.g. `https://vinq-api.<name>.workers.dev`. Needed because Jio, Airtel and ACT block `supabase.co`. |
| `SUPABASE_ANON_KEY` | Supabase → Project Settings → API Keys → the **anon / publishable** key. Never the `service_role` or `sb_secret_` key. |
| `SUPABASE_URL` | Already used by other workflows. Only used for a build when `VINQ_API_URL` is missing and you tick "Build without the India relay". |
| `EXPO_PUBLIC_SENTRY_DSN` (optional) | Sentry DSN for crash reports. |

Optional repository **variable** (not secret) `EXPO_PUBLIC_AUTH_PROVIDERS`, e.g. `discord,google`,
only after those providers are set up in Supabase.

### 4. Server side, once

- Apply the pending database migrations (`0020_round2`, `0021_age_and_content`). The new
  build's age step and safety settings need them.
- Supabase → Authentication → URL Configuration: add exactly `vinq://auth/callback`.
- Set the Edge Function secret `VINQ_PUBLIC_API_URL` to the relay URL and redeploy
  `steam-link`, so Steam linking works through the relay.

## Build and share the beta APK

1. GitHub → **Actions → Android build → Run workflow**, profile **preview**.
2. The run's summary links to the build on expo.dev. It takes about 10–30 minutes, and
   Expo emails you when it's done.
3. On the build page, use **Install** (QR code or link) or download the `.apk`. Share that
   link with testers.
4. Testers open the link on their Android phone and allow "Install unknown apps" for their
   browser when asked. Later builds install over the old one and keep the sign-in.

## Google Play closed testing

1. Run **Android build** with profile **production** and download the `.aab`.
2. In Play Console: create the app (package `com.abhiram35.vinq`), then
   Testing → **Closed testing** → create a track and upload the `.aab`.
3. Fill the store listing, Data safety and content rating from `docs/launch/`. Privacy policy:
   https://abhiram35.github.io/Mvp/privacy.html, account deletion:
   https://abhiram35.github.io/Mvp/delete-account.html
4. Add at least 12 testers' Gmail addresses and keep the test running for 14 days before
   applying for production access.

## Quick fixes without a new build

GitHub → **Actions → Android update**, pick the channel (`preview` for APK testers,
`production` for Play builds) and describe the change. Phones pick it up the next time the
app opens. Only JavaScript changes travel this way; a new native module, permission or
app version needs a new **Android build**.

## Push notifications (later)

Remote push on Android needs Firebase Cloud Messaging. Until it's set up, the in-app
notification inbox still works and the app skips push quietly. To turn it on: create a
Firebase project, add an Android app `com.abhiram35.vinq`, add its `google-services.json`
as `android.googleServicesFile` in `app.json`, and upload an FCM V1 service-account key
in expo.dev → project → Credentials. Then make a new build.

## What the build asks for on the phone

Internet, notifications, vibration, and access to the photo you pick for your profile
picture. Camera, microphone, "display over other apps" and storage writing are
blocked in `app.json` because Vinq doesn't use them.

## Check live grants

The live database once drifted from the migrations: grants from 0009/0010 never reached it, which
broke every new Community post ("permission denied for table community_posts"). After applying
migrations, compare the live column grants with a freshly migrated database (`supabase/tests/run.sh`
builds one as `gg_scratch`):

```sql
select table_name || '|' || privilege_type || '|' || column_name
from information_schema.column_privileges
where table_schema = 'public' and grantee = 'authenticated' and privilege_type in ('INSERT', 'UPDATE')
order by 1;
```

Run it on both and diff the output; `supabase/tests/grants_test.sql` checks the grants the app
depends on.

## In-app updates (GitHub test APKs)

Test APKs built by **Android test APK** (`.github/workflows/android-test-apk.yml`) update
themselves: no more downloading from a link.

- Each build knows its commit (`EXPO_PUBLIC_BUILD_SHA`) and is marked `EXPO_PUBLIC_UPDATE_CHANNEL=github-test`.
- On start (and every 6 hours in the foreground) the app asks GitHub for the newest `test-<sha>`
  pre-release. If it's a different commit, an **Update ready** bar appears above the tabs, with the
  merged PR's title as "What's new". **Update** downloads the APK (progress bar) and opens Android's
  installer; **✕** hides it for 12 hours. Settings → About → **Check for updates** does the same.
- Only files from this repo's own release downloads are accepted.
- The first time, Android asks to allow "Install unknown apps" for Vinq.
- Test builds get `REQUEST_INSTALL_PACKAGES` and a rising `versionCode` (100 + run number) so each
  APK installs over the last. **Play / EAS builds must not have that permission**: they update from
  the store (and EAS Update can push JavaScript-only changes once `EXPO_TOKEN` is set up).
- The test key is public, so this is only for the small test group (same note as above).
