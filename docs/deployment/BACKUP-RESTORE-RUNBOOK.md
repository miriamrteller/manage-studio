# Backup & restore runbook — production database

**Written:** 2026-08-07 · Workflow: [.github/workflows/backup-prod.yml](../../.github/workflows/backup-prod.yml)

Free-tier Supabase has **no PITR and no daily backups**. A nightly GitHub
Actions job dumps the prod database (schema + data + manifest), encrypts it,
and uploads it to a private Cloudflare R2 bucket. Retention: 30 nightlies,
13 monthlies (R2 lifecycle rules, kept in the R2 dashboard).

**A backup nobody has restored is a hope, not a backup — rehearse §Full
restore once after setup, and again before the first real tenant.**

- Bucket: `manage-studio-db-backups` (private; **not** inside the Supabase
  project — a backup stored inside the thing it protects dies with it)
- Object layout: `nightly/<date>_<sha>.tar.gz.gpg` + `.manifest.json`;
  `predeploy/<time>_<sha>…` taken by deploy-prod right before every prod
  deploy (no lifecycle rule — add `predeploy/` 400 days in the dashboard if
  wanted). Both made by `scripts/ci/backup-prod-to-r2.sh`. Since 2026-11-01
  the tarball also holds `migrations.csv`
  (the manifest is plaintext: date, main SHA, migration count, checksums —
  it ties every dump to the exact app version that produced it)
- Encryption: gpg to the `OpalSwift DB Backups v2` key
  (`78851A6D0ECC930F318E33E69199DE35E6163A41`). Public key lives in the repo
  (`.github/backup-encryption-public-key.asc`); the **private key exists
  only in the password manager**. Losing it makes every backup unreadable —
  it is exactly as precious as the DB encryption key.
  *(History: the v1 key's private half was lost to temp-folder cleanup on
  2026-08-16, before any readable backup existed. Every v1-era nightly —
  2026-08-17 through the morning run of 2026-08-20, four in total, since the
  schedule kept running until the v2 rotation merged — was permanently
  unreadable; all were deleted on 2026-08-20. The first verified v2 backup
  landed the same day and passed a full restore rehearsal: object downloaded
  from R2, decrypted with the password-manager key, checksums matched the
  manifest.)*
- Retention lifecycle rules were set by hand in the dashboard on 2026-08-20
  (prefix `nightly/` expire 30 days; prefix `monthly/` expire 400 days),
  because the Object R&W token lacks bucket-admin rights. The dashboard is the
  only place they are kept: the workflow no longer tries to set them (it got
  AccessDenied every night, and with a stronger token it would have written
  only these two and dropped the `files/` rules).
- The dump includes `private.platform_config` (cron secret, and the
  encryption key once set) and all tenant PII — which is *why* it is
  encrypted before upload.
- **Storage files** (signed form and contract PDFs, legal documents,
  payment screenshots, expense receipts: the buckets listed in the script) are backed up by the same workflow's `files` job,
  encrypted, under `files/` in the same R2 bucket. See §Files.

## Setup (owner, one-time)

1. **Enable R2** on the Cloudflare account (Dashboard → R2 → purchase/enable;
   free tier covers this comfortably, a payment method is required).
2. **Create the bucket** `manage-studio-db-backups` (location hint: EU, to
   match the Frankfurt data-residency reasoning in GO-LIVE-PLAN).
3. **R2 API token**: R2 → Manage API Tokens → Create — *Object Read & Write*,
   scoped to this one bucket. Note the Access Key ID + Secret.
4. **Repo secrets** (GitHub → Settings → Secrets and variables → Actions),
   or from a checkout with `gh` logged in:

   ```bash
   gh secret set R2_ACCOUNT_ID
   ```
   ```bash
   gh secret set R2_ACCESS_KEY_ID
   ```
   ```bash
   gh secret set R2_SECRET_ACCESS_KEY
   ```
   ```bash
   grep -E "^SUPABASE_DB_PASSWORD=" .env.prod | cut -d= -f2- | xargs -I{} printf 'postgresql://postgres.oogxajjanbyqhljxcmql:{}@aws-0-eu-central-1.pooler.supabase.com:5432/postgres' | gh secret set SUPABASE_PROD_DB_URL
   ```
   (The pooler host `aws-0-eu-central-1` is verified; the direct `db.<ref>`
   host is IPv6-only and unreachable from GitHub runners too.)
5. **Store the private key**: move the generated
   `backup-private-key-STORE-IN-PASSWORD-MANAGER.asc` into the password
   manager, then delete the file.
6. **Test**: Actions → backup-prod → Run workflow. Green run + an object in
   the bucket, then rehearse §Full restore below.

If a secret is missing, the job fails.

## Full restore

Everything unpacked here is personal data. Work in a folder **outside any checkout**, on a
trusted computer, and do the last step.

1. Download the newest `predeploy/…` or `nightly/…tar.gz.gpg` and its manifest from R2.
   Prefer one whose manifest says `"complete": true`.
2. Decrypt and unpack (import the private key from the password manager first):
   ```bash
   gpg --import backup-private-key.asc
   mkdir -m 700 ~/opalswift-restore
   gpg -d backup.tar.gz.gpg | tar xz -C ~/opalswift-restore
   ```
3. Create a fresh Supabase project. The restore refuses one that is in use or has timers.
4. Restore, from a checkout of `main`, via the session pooler URL of the target project:
   ```bash
   scripts/restore/restore.sh ~/opalswift-restore "$TARGET_DB_URL"
   ```
   It puts everything back in one go (all or nothing), then compares the rows of every
   table and the structure with the backup, and names whatever differs. "Same as when the
   backup was made" is the line to wait for.
5. Check out the version to run: `main_sha` from the manifest, then
   `supabase migration list`. A `predeploy/` backup is taken before that release's own
   migrations, so the list can show newer ones here: run `supabase db push` to add them.
6. If the project ref changed: set `supabase_functions_url` in `private.platform_config`
   to the new project (**before step 9**), re-run Phase C secrets, and rebuild the
   frontend with the new `VITE_SUPABASE_URL`.
7. `supabase link` to the target ref, deploy the functions, and set what lives in the
   dashboard and not in the database: Auth hooks, redirect addresses, sign-in providers.
8. Put the stored files back (§Restore files), then `pnpm verify:prod` against the project.
9. **Start the timers last.** They send reminders and take monthly payments from the
   moment they exist. Only on the project that takes over, only after step 6, and only
   once the old project is off:
   ```bash
   psql "$TARGET_DB_URL" -v ON_ERROR_STOP=1 -f ~/opalswift-restore/cron.sql
   ```
10. Delete the unpacked copy and the key file:
    ```bash
    rm -rf ~/opalswift-restore backup.tar.gz.gpg backup-private-key.asc
    ```

What is in a backup: `schema.sql`, `data.sql` (sign-in accounts and the list of stored
files included), `migrations.csv`, `custom.sql` (our policies, triggers and event triggers
around Supabase's own tables), `cron.sql` (timers), `structure.txt` (what step 4 compares
with) and `manifest.json`. Edge Function secrets and dashboard settings are kept elsewhere:
`docs/deployment/SHARED-SECRETS.md`.

### Older backups (without `structure.txt`)

Make the three extra files first. Check out `main_sha` in a folder of its own and run
`supabase start` there; then, in an empty folder, run `scripts/ci/backup-dump.sh` from a
checkout of `main` with `DB_URL` set to that local database. Copy `custom.sql`, `cron.sql`
and `structure.txt` from its output beside the backup's own files. In the backup's
`data.sql`, delete the `COPY "storage"."buckets_vectors"` and
`COPY "storage"."vector_indexes"` blocks. Then restore as above; when `main_sha` had
migrations the backup didn't, the comparison lists them. Without a `migrations.csv`, make
one from the first `manifest.migrations` files in `supabase/migrations` at `main_sha`.

## Restore rehearsal (local, no hosted project)

```bash
gpg --import backup-private-key.asc          # from the password manager
pnpm exec bash scripts/restore-rehearsal.sh <backup.tar.gz.gpg>
```

Decrypts, checks the manifest checksums, restores into a throwaway local Supabase project
that only this computer can reach, and compares rows and structure. It deletes everything
on exit, and says so if it can't. Keep the backup file outside any checkout.

CI runs the same rehearsal on made-up data for every database, backup or restore change
(`local-stack` job). A real backup needs the real key, so only the owner can rehearse one:
do it before the first paying studio and every six months, and note the date in the
security procedure's private record.

## Per-tenant restore (one client's data damaged, others fine)

Never restore a full dump over a live multi-tenant database. Instead:

1. Full-restore the dump into a **scratch** Supabase project (§above, steps
   1–5 only).
2. Every tenant-owned table carries `tenant_id`. Extract only the affected
   tenant from the scratch DB, e.g.:
   ```bash
   psql "$SCRATCH_DB_URL" -c "\copy (SELECT * FROM engagements WHERE tenant_id = '<TENANT>') TO 'engagements.csv' CSV HEADER"
   ```
   Repeat per damaged table (payments, people, accounts, …) — consult the
   FK order in the migrations when re-inserting.
3. Reconcile into prod with explicit `INSERT ... ON CONFLICT` statements in a
   transaction — reviewed by hand, never blind `\copy` into the live DB.
4. Delete the scratch project when done (it contains every tenant's data).

## Monitoring

A failed nightly run emails the repo owner (GitHub default for scheduled workflows).
This repository is public, so a failure opens no issue: open the run from the email and
sort it out privately. "Not finished" on the database job means the dump was uploaded and
one of the smaller files (`custom.sql`, `cron.sql`, `structure.txt`) was not made. Treat
two failures in a row as an incident.

## Files (Supabase Storage)

The `files` job in backup-prod runs `scripts/ci/backup-files-to-r2.sh` every night.
It copies only new or changed objects (rclone sync, compared by size and time),
from the prod buckets listed in `BUCKETS` in that script: signed waivers and forms,
receipt and tax document copies, studios' legal PDFs, payment screenshots and
expense receipts. Logos and other pictures a studio can upload again are left out
on purpose (owner, 31 Dec 2026: as small as possible, nothing important missed).
**A new bucket is not backed up until it is added to `BUCKETS`.**

| R2 prefix (bucket `manage-studio-db-backups`) | What | Kept |
| --- | --- | --- |
| `files/current/<bucket>/…` | Mirror of Storage as of last night | Always |
| `files/history/<YYYY-MM-DD>/<bucket>/…` | Files deleted or replaced that night | 30 days |
| `files/monthly/<YYYY-MM>/<bucket>/…` | Copy of the mirror on the 1st | 400 days |

**Why encrypted, and how.** The PDFs carry signers' ID numbers and addresses, so
they get the same protection as the database dump. GPG does not suit an
incremental mirror (each night would re-upload everything), so the files use
rclone's `crypt`: each file's name and contents are encrypted with
`FILES_BACKUP_PASSWORD` + `FILES_BACKUP_SALT`. Folder names stay readable (bucket,
tenant id, document type; no personal data) so the 30-day and 400-day rules can
match their prefixes. Losing the password and salt makes the file backups
unreadable: keep both in the password manager next to the GPG key.

Safety stops: the job refuses to sync when Storage lists no objects but the
backup has some (wrong key or outage), and stops after 200 deletions in one
night. Anything it would have deleted is in `files/history/` for 30 days.

### Setup (owner, one-time)

1. **Supabase S3 access key** (prod project): Dashboard → Project Settings →
   Storage → **S3 Connection** → *New access key*. It can read every bucket and
   bypasses RLS: treat it like the service-role key.
2. **Encryption password and salt**: two long random strings, e.g.
   ```bash
   openssl rand -base64 48
   ```
   Run it twice. Save both in the password manager **first**.
3. **GitHub secrets** (in the `production-nightly` environment, like
   `SUPABASE_PROD_DB_URL`; repo-level also works). The R2 secrets are reused.
   ```bash
   gh secret set SUPABASE_PROD_S3_ACCESS_KEY_ID --env production-nightly
   ```
   ```bash
   gh secret set SUPABASE_PROD_S3_SECRET_ACCESS_KEY --env production-nightly
   ```
   ```bash
   gh secret set FILES_BACKUP_PASSWORD --env production-nightly
   ```
   ```bash
   gh secret set FILES_BACKUP_SALT --env production-nightly
   ```
4. **R2 lifecycle rules** (Dashboard → R2 → `manage-studio-db-backups` →
   Settings → Object lifecycle rules), next to the existing two:
   prefix `files/history/` expire after **30 days**; prefix `files/monthly/`
   expire after **400 days**. No rule for `files/current/`.
5. **Test**: Actions → backup-prod → Run workflow. The `files` job summary shows
   the object count. Then restore one file (below) to prove the password works.

If one is missing, the job fails.

### Restore files

On a trusted machine with `rclone` installed, set the remotes for this shell
only (values from the password manager and the Cloudflare/Supabase dashboards):

```bash
export RCLONE_CONFIG_R2_TYPE=s3 RCLONE_CONFIG_R2_PROVIDER=Cloudflare \
  RCLONE_CONFIG_R2_ENDPOINT="https://<R2_ACCOUNT_ID>.r2.cloudflarestorage.com" \
  RCLONE_CONFIG_R2_ACCESS_KEY_ID=<R2 key id> RCLONE_CONFIG_R2_SECRET_ACCESS_KEY=<R2 secret>
export RCLONE_CONFIG_VAULT_TYPE=crypt RCLONE_CONFIG_VAULT_REMOTE=r2:manage-studio-db-backups/files \
  RCLONE_CONFIG_VAULT_FILENAME_ENCRYPTION=standard RCLONE_CONFIG_VAULT_DIRECTORY_NAME_ENCRYPTION=false \
  RCLONE_CONFIG_VAULT_PASSWORD="$(rclone obscure '<FILES_BACKUP_PASSWORD>')" \
  RCLONE_CONFIG_VAULT_PASSWORD2="$(rclone obscure '<FILES_BACKUP_SALT>')"
```

- **Look**: `rclone ls vault:current/tenant-legal-documents/<tenant id>` shows the
  real file names.
- **One file back** (deleted or replaced by mistake): find it in
  `vault:history/<date>/…` (or `vault:current/…`), then
  `rclone copy vault:history/<date>/<bucket>/<path> ./restore/` and upload it
  in the Supabase dashboard to the same bucket and path.
- **A whole bucket or project** (after a database restore into a new project):
  add that project's S3 key as a `target` remote
  (`RCLONE_CONFIG_TARGET_TYPE=s3`, `_PROVIDER=Other`,
  `_ENDPOINT=https://<new ref>.storage.supabase.co/storage/v1/s3`,
  `_REGION=eu-central-1`, `_FORCE_PATH_STYLE=true`, key id and secret), create the
  buckets with the same names and settings (they are in the migrations), then
  `rclone copy vault:current target: --transfers 8`.
  For a past month use `vault:monthly/<YYYY-MM>` instead.
- Paths are the same as in Storage, so the database rows that point at files
  (`storage_path` columns) stay valid.

## Studio copies (studios deleted for not paying)

Before a studio that stopped paying is deleted, `studio-files.yml` makes one copy of everything it
kept, encrypted to the same backup key, in the private bucket `studio-copies` (kept 13 months).
Each run opens only a **test** copy made with a throwaway key: it can't prove that the real private
key opens a real copy. So this proof is done by hand, once, **before any studio can be deleted**.

The app enforces it: until it is recorded (step 5), every studio that stopped paying is held, and
nothing is emailed, closed or deleted. **Best done by 1 March 2027**: the first warning email of a
new studio would go at the earliest 14 + 60 days after it signs up, so mid-March 2027. Done later,
nothing breaks: each studio then gets its first email a full 30 days before it closes.

1. **Dev, SQL editor:** put a throwaway self-serve studio at the closing step (its web address in
   place of `<subdomain>`; never on live):

   ```sql
   WITH t AS (
     UPDATE tenants SET signup_source = 'self_serve', trial_ends_at = now() - interval '91 days',
            created_at = (SELECT studio_deletion_from FROM platform_billing_settings) + interval '1 second'
      WHERE subdomain = '<subdomain>' RETURNING id, trial_ends_at)
   INSERT INTO studio_deletion_steps (tenant_id, stopped_at, closed_at, sent)
   SELECT id, trial_ends_at, now(), jsonb_build_object(
            'email1', jsonb_build_object('at', now(), 'delivered', true),
            'email2', jsonb_build_object('at', now(), 'delivered', true),
            'email3', jsonb_build_object('at', now(), 'delivered', true),
            'files_wanted', jsonb_build_object('kind', 'closing', 'at', now(), 'link_ends_at', now() + interval '30 days'))
     FROM t;
   ```

2. **GitHub:** Actions → studio-files → Run workflow → `dev`. It must end with `1 made` and
   `copy checked: true`.
3. **Dev website, signed in as the platform owner:** Platform → Billing → Due to be deleted →
   **Encrypted copy**. The file downloads (`….zip.gpg`).
4. **On the computer with the password manager:** save the `OpalSwift DB Backups v2` private key to
   a file, then:

   ```bash
   gpg --import backup-private-key.asc
   gpg --output studio-copy.zip --decrypt <downloaded file>.zip.gpg
   unzip -t studio-copy.zip      # every line says OK
   ```

   Open `data.json` inside and check it names the studio from step 1. Then delete the key file, the
   ZIP and the download, and remove the key again: `gpg --delete-secret-keys 78851A6D0ECC930F318E33E69199DE35E6163A41`.
5. **Live website, signed in as the platform owner:** Platform → Billing → Due to be deleted →
   **I opened a real copy**. Press it only when step 4 worked: from then on the emails, closing and
   deleting run by themselves. The page shows the day it was recorded.

If the backup key is ever replaced, do steps 1 to 4 again with the new key.
