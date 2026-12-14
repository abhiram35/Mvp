# Testing Vinq

Four layers, from fastest to slowest:

| Layer | What | Where | Runs in CI |
| --- | --- | --- | --- |
| Unit | Jest (`jest-expo`) on app logic | `src/**/__tests__/*.test.ts(x)` | `ci.yml` → `check` |
| SQL | Migrations + hardening checks on plain PostgreSQL 16 | `supabase/tests/run.sh` | `ci.yml` → `sql` |
| Edge functions | Deno check / lint / test | `supabase/functions/**/*_test.ts` | `ci.yml` → `functions` |
| End to end | Maestro flows on a device or emulator | `.maestro/*.yaml` | Not in CI (run locally) |

## 1. Unit tests (Jest)

```bash
npm ci
npm test                 # all tests
npm test -- clips        # tests whose path matches "clips"
npm test -- --watch
npx tsc --noEmit         # typecheck
npm run lint
```

Jest only picks up `src/**/__tests__/**/*.test.[jt]s?(x)` (see `package.json` → `jest`).

## 2. SQL tests

`supabase/tests/run.sh` creates a scratch database, loads Supabase stand-ins (`stubs.sql`: roles,
`auth`/`storage` schemas), applies every migration in `supabase/migrations`, applies
`0019_hardening.sql` a second time to prove it is idempotent, then runs `hardening_test.sql`.
It exits non-zero on the first failure.

Locally, against any PostgreSQL 16 you can reach as a superuser:

```bash
# Option A: Docker
docker run --rm -d --name vinq-pg -e POSTGRES_PASSWORD=postgres -p 5432:5432 postgres:16
PGHOST=localhost PGUSER=postgres PGPASSWORD=postgres bash supabase/tests/run.sh

# Option B: a local cluster (as root the script uses `runuser -u postgres` and starts 16/main)
bash supabase/tests/run.sh
```

`GG_TEST_DB` changes the scratch database name (default `gg_scratch`). It is dropped and
re-created on each run.

In CI the `sql` job runs the same script against a `postgres:16` service container with
`PGHOST/PGUSER/PGPASSWORD` set. If `supabase/tests/run.sh` does not exist the job logs a notice
and passes.

## 3. Edge function tests (Deno)

```bash
cd supabase/functions
deno check */index.ts
deno lint
deno test --permit-no-files     # every *_test.ts, e.g. steam-link/handler_test.ts
```

Install Deno 2: <https://docs.deno.com/runtime/getting_started/installation/>.
Jest and `tsc` never see these files (tsconfig excludes `supabase/functions`).

## 4. End-to-end tests (Maestro)

### Flows

| File | Journey | Extra env / data it needs |
| --- | --- | --- |
| `01_signup_onboarding.yaml` | Sign up → 5 onboarding steps (VALORANT as the game) → Clips home | Email confirmation OFF on the test project; `E2E_EMAIL_DOMAIN` (default `example.com`) |
| `02_find_duo.yaml` | Play tab → Queue up → Cancel search → queue again → back out of the result | none |
| `03_post_clip.yaml` | Post a YouTube link → clip page → found in the feed → delete it | `CLIP_URL`, `CLIP_GAME` (defaults in the file) |
| `04_scrim.yaml` | Lobby → Scrims → open an open scrim → request as my team → withdraw | Test account captains a team; an open scrim from another team exists |
| `05_party_lobby.yaml` | Lobby → empty slot → invite sheet → invite a friend → pending slot → cancel + leave | `PARTY_FRIEND_NAME` (an accepted friend's display name) |
| `06_report_block.yaml` | Profile (deep link) → report → block → Me → Blocked players → unblock | `TARGET_USER_ID`, `TARGET_DISPLAY_NAME` (a second account) |
| `07_theme_switch.yaml` | Me → Theme → Defuse → Ronin → Protocol | none |

`subflows/login.yaml` is shared: it launches the app and signs in with `TEST_EMAIL` /
`TEST_PASSWORD` if needed, ending on the Clips tab. Flows 03–07 clean up after themselves so
they can be re-run. 01 creates a new user each run; delete them on the test project with
`delete from auth.users where email like 'vinq.e2e+%';`.

Use a **staging** Supabase project, never production: the flows create users, clips,
reports and scrim requests.

### Install Maestro

```bash
curl -fsSL "https://get.maestro.mobile.dev" | bash   # macOS / Linux / WSL; needs Java 17+
maestro --version
```

Docs: <https://docs.maestro.dev>.

### Build the app for testing

Maestro drives an installed app with id `com.abhiram35.vinq`; it cannot use Expo Go.

- **Preview build (recommended, no bundler needed):** `npx eas-cli@latest build --profile preview --platform android`
  then install the APK: `adb install vinq.apk`. Point its `EXPO_PUBLIC_SUPABASE_*` EAS
  environment variables at the staging project.
- **Local release build:** `npx expo run:android --variant release` (generates `android/`,
  which is git-ignored by Continuous Native Generation; do not edit it by hand).
- **Development build:** `npx expo run:android` or `eas build --profile development`, then
  `npx expo start --dev-client`. Open the app once by hand and connect it to the bundler before
  running flows (the dev launcher screen is not automated), and dismiss the dev menu onboarding.

### Android emulator

1. Android Studio → Device Manager → create a Pixel device with a recent Google APIs image.
2. Start it (`emulator -avd <name>`) and check `adb devices` lists it.
3. Turn **off** "Remove animations" (Settings → Accessibility): with reduce motion on, the
   duo radar skips its minimum 1.6 s search and `02_find_duo.yaml`'s cancel step can miss it.
4. Keep the system language English: selectors match English copy.

### Run

```bash
export TEST_EMAIL=e2e@your-domain.test TEST_PASSWORD='…'

maestro test .maestro/07_theme_switch.yaml \
  -e TEST_EMAIL="$TEST_EMAIL" -e TEST_PASSWORD="$TEST_PASSWORD"

# Everything, in the order from .maestro/config.yaml:
maestro test .maestro/ \
  -e TEST_EMAIL="$TEST_EMAIL" -e TEST_PASSWORD="$TEST_PASSWORD" \
  -e PARTY_FRIEND_NAME="E2E Buddy" \
  -e TARGET_USER_ID=00000000-0000-0000-0000-000000000000 -e TARGET_DISPLAY_NAME="E2E Target"

# Only some tags:
maestro test .maestro/ --include-tags smoke -e TEST_EMAIL=… -e TEST_PASSWORD=…

maestro studio   # inspect the live view hierarchy to find or debug selectors
```

The flows use Android's `back` command in a few places (03, 05, 06, 07); they are
Android-first. On iOS replace `back` with a tap on the header back button.

### Test data on the staging project

- `TEST_EMAIL` account: fully onboarded, plays VALORANT, captain of a VALORANT team, with
  one accepted friend (`PARTY_FRIEND_NAME`).
- A second account (`TARGET_USER_ID` / `TARGET_DISPLAY_NAME`) to report and block.
- At least one open scrim posted by another team in a game the test team plays.
- Auth → Providers → Email → "Confirm email" OFF (for flow 01 only).

### How the selectors work

- Maestro `text` selectors are case-insensitive regexes matched against an element's text,
  its placeholder (hint) and its accessibility label (Android `content-desc`). Protocol and
  Defuse render headings, buttons and tab labels in UPPERCASE; the flows depend on the
  case-insensitive match.
- Escape regex characters in literal labels: `"Forgot password\\? Reset it with a code"`.
- Text fields are targeted by placeholder, not by their label: `TextField` renders the label
  as a separate `Text` above the input, so tapping the label does not focus the input.
- `Button` sets `accessibilityLabel` to its title, so buttons match by title.
- The app has almost no `testID`s today (only `PlayTabButton` passes one through), so flows use
  visible copy and accessibility labels. A copy change can break a flow: run them after
  changing user-facing strings.

### Needs testID

Elements without a stable, unique label. The flows work around them; a `testID` would make
them robust:

- needs testID: `src/features/profile/Checkbox.tsx`: the box of the terms checkbox on
  `src/app/(auth)/sign-up.tsx`. The row's label holds tappable "Terms" / "Community Guidelines"
  links, so a tap on the row can open an alert instead of ticking the box (01 retries).
- needs testID: `src/features/scrims/components.tsx`: `ScrimCard` (e.g. `scrim-card-<id>`). The
  flow matches the long dynamic label `"… versus open slot, …"`.
- needs testID: `src/app/settings/blocked.tsx`: the per-row "Unblock" button (all rows share
  the label "Unblock"; e.g. `unblock-<blocked_id>`).
- needs testID: `src/features/lobby/components.tsx`: `InviteSheet` close button (it shares the
  "Close" label with the full-screen backdrop; 05 uses Android back instead).
- needs testID: `src/features/clips/ClipPage.tsx`: the rail's "More options" button (one per
  rendered page of the feed; 03 picks the one above the clip's title). E.g. `clip-more-<id>`.
- needs testID: `src/features/lobby/components.tsx`: `PartySlots` slots (e.g. `party-slot-<n>`);
  empty slots all share "Empty slot. Invite a friend".
- needs testID: `src/app/(tabs)/_layout.tsx`: tab buttons (`tabBarButtonTestID`) for Clips,
  Lobby, Hub, Me. Their labels change case by theme and are short words that could collide
  with other text.

### Missing feature

- No party **invite link** exists: parties are invite-by-friend only
  (`src/app/(tabs)/lobby.tsx`, `InviteSheet`). `05_party_lobby.yaml` asserts the invite sheet and
  the pending-invite slot instead. When a shareable link ships, give it a testID
  (e.g. `party-invite-link`) and add an `assertVisible` to flow 05.

## 5. GitHub Actions

| Workflow | Trigger | What |
| --- | --- | --- |
| `ci.yml` | push to `main`, pull requests | `check` (tsc, lint, Jest), `functions` (Deno), `sql` (`supabase/tests/run.sh` on `postgres:16`) |
| `security.yml` | push to `main`, pull requests, weekly (Mon) | `npm audit --audit-level=high --omit=dev` (report-only) and gitleaks secret scan |
| `keepalive.yml` | every 3 days, manual | `POST /rest/v1/rpc/ping` so the free Supabase project does not pause |
| `check-clips.yml` | every 6 hours, manual | `POST /functions/v1/check-clips` with the `x-gg-cron-secret` header |

All workflows use `permissions: contents: read` (the gitleaks job adds `pull-requests: read`
to list a PR's commits). Scheduled workflows skip with a warning when their secrets are missing.

### Repository secrets

Settings → Secrets and variables → Actions → New repository secret:

| Secret | Used by | Value |
| --- | --- | --- |
| `SUPABASE_URL` | keepalive, check-clips | `https://<project-ref>.supabase.co` |
| `SUPABASE_ANON_KEY` | keepalive | Project Settings → API → anon / publishable key |
| `CHECK_CLIPS_SECRET` | check-clips | A long random string; set the same value as the edge function's secret (`supabase secrets set CHECK_CLIPS_SECRET=…`) |
| `TEST_EMAIL` | Maestro (local or a future E2E job) | Onboarded test account on the staging project |
| `TEST_PASSWORD` | Maestro | That account's password |
| `GITLEAKS_LICENSE` | security (optional) | Only if the repo moves to a GitHub organization |

Prerequisites on the Supabase side:

- `keepalive.yml` needs a `public.ping()` function executable by `anon`, for example:

  ```sql
  create or replace function public.ping() returns text
    language sql stable security invoker set search_path = '' as $$ select 'pong'::text $$;
  revoke all on function public.ping() from public;
  grant execute on function public.ping() to anon, authenticated;
  ```

- `check-clips.yml` needs the `check-clips` edge function deployed and checking the
  `x-gg-cron-secret` header against its `CHECK_CLIPS_SECRET` secret.
