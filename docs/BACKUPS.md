# Backups (free, encrypted, weekly)

The free Supabase plan has no downloadable backups, so `.github/workflows/backup.yml` makes one every Sunday
(03:23 UTC) and on demand (**Actions → Database backup → Run workflow**). It runs `pg_dump` and stores the result as a
GitHub Actions artifact for **90 days**.

**The repository is public, so every backup is encrypted with GPG (AES256) before it is uploaded.** The plain dump only
exists on the runner's disk during the job and is deleted at the end. The job also decrypts its own file once to prove the
passphrase works. Without `BACKUP_PASSPHRASE` the artifact is useless to anyone, including you: store the passphrase in a
password manager, **not** only in GitHub.

What is in a backup: the whole database (`public` data, `auth.users` with password hashes, chats, reports) as a custom-format dump
(`vinq-<time>.dump.gpg`) and a schema-only SQL file (`vinq-schema-<time>.sql.gpg`).
What is **not**: files in Storage (avatars). Those are small and re-uploadable; export them from the dashboard if you need them.

## 1. Set it up (once)
1. **SUPABASE_DB_URL**: Supabase dashboard → **Connect** (top bar) → **Session pooler** → copy the URI
   (`postgresql://postgres.<ref>:<password>@aws-0-<region>.pooler.supabase.com:5432/postgres`) and put your database password
   in place of `[YOUR-PASSWORD]` (Project Settings → Database → Reset database password if you do not know it).
   Use the **session pooler** (port 5432): GitHub's runners only speak IPv4, and the direct connection is IPv6 on the free plan.
   Not the transaction pooler (port 6543), which `pg_dump` cannot use.
2. **BACKUP_PASSPHRASE**: a long random passphrase, e.g. `openssl rand -base64 32`. Save it in a password manager first.
3. GitHub → repository **Settings → Secrets and variables → Actions → New repository secret**: add both names exactly as above.
4. **Actions → Database backup → Run workflow**. A green run with an artifact `vinq-db-backup-<id>` means it works.
   Without the secrets the job succeeds with a warning ("skipping the backup") and does nothing.

The workflow installs `postgresql-client-17` from the official PostgreSQL apt repository (the client must be at least as new as
the server; if Supabase upgrades to a newer major version, change `17` in `backup.yml`).

## 2. Download and decrypt
```bash
# GitHub: Actions → the run → Artifacts → vinq-db-backup-<id> (zip), or with the GitHub CLI:
gh run download <run-id> -n vinq-db-backup-<run-id> -D backup && cd backup

gpg --batch --pinentry-mode loopback --passphrase "$BACKUP_PASSPHRASE" \
    --output vinq.dump --decrypt vinq-<time>.dump.gpg
pg_restore --list vinq.dump | head        # sanity check: lists tables
```
Delete the decrypted file when you are done (`rm vinq.dump`). Never commit it or attach it to an issue.

## 3. Restore
Into an empty database (a new Supabase project, or local PostgreSQL 17):
```bash
pg_restore --no-owner --no-privileges --clean --if-exists --dbname "$TARGET_DB_URL" vinq.dump
```
- On a **new Supabase project** the `auth`, `storage` and `extensions` schemas already exist, so you will see "already exists"
  errors for those objects. They are expected; the `public` tables and the `auth.users` rows are what matter. If you prefer, run
  `supabase/migrations/0001…latest` on the new project instead and restore data only:
  `pg_restore --data-only --disable-triggers -n public -n auth ...` (restore `auth` first so foreign keys to `auth.users` hold).
- Re-create secrets that are not in the database: Edge Function secrets (`supabase secrets set …`), the Vault entries for
  `send_push_url` / `send_push_secret` (docs/GO_LIVE.md, push section), and the moderators table is included in the dump.
- Point the app at the new project (`EXPO_PUBLIC_SUPABASE_URL` / `EXPO_PUBLIC_SUPABASE_ANON_KEY`) only after you have checked
  the restore.

## 4. Restore drill (do it once now, then every few months)
A backup you have never restored is a hope, not a backup.
1. Run the workflow manually and download the newest artifact.
2. Decrypt it (step 2). If decryption fails, the passphrase in your password manager is wrong: fix that first.
3. Start a scratch database: `createdb vinq_drill` (any local PostgreSQL 15+, or a second free Supabase project).
4. `pg_restore --no-owner --no-privileges --dbname vinq_drill vinq.dump` (errors about missing Supabase roles/extensions are normal).
5. Compare with production:
   ```sql
   select count(*) from public.profiles;
   select count(*) from public.clips;
   select max(created_at) from public.messages;
   ```
   The counts must be close to production (the dump is from the time of the run) and the newest rows no older than the backup.
6. Drop the scratch database and the decrypted file: `dropdb vinq_drill; rm vinq.dump`.
7. Note the date of the drill in your beta checklist (docs/GO_LIVE.md).

## Housekeeping
- Artifacts expire after 90 days; the weekly schedule keeps about 13 recent copies. Need a longer history? Download one and keep the
  **encrypted** file somewhere private (never the decrypted one).
- Rotating the passphrase: change the secret; older artifacts still need the passphrase they were made with, so keep the old one too.
- A leaked `SUPABASE_DB_URL` is a leaked database password: reset it in Project Settings → Database and update the secret.
- GitHub disables scheduled workflows after 60 days without repository activity; if the weekly run stops, re-enable it in the Actions tab.
