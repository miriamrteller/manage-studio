# Dev → prod pipeline (database + Edge Functions)

**Written:** 2026-11-01 · Workflows: `ci.yml` (database jobs; db-ci.yml was merged into it), `deploy-dev.yml`,
`deploy-prod.yml`, `deploy-dev-web.yml`, `db-health.yml`, `backup-prod.yml`

If you know Azure DevOps release pipelines, this is the same shape:

| Azure DevOps | Here (GitHub Actions) |
|---|---|
| Build + tests on a pull request | **CI** runs on every PR |
| "Dev" stage, auto after merge | **deploy-dev** runs on every merge to `main` |
| "Prod" stage, auto after a green build | **deploy-prod** runs on its own once CI on `main` is fully green (owner rule, 16 Dec 2026: no separate approval) |
| Who may deploy | Only `main` and `prod-*` tags (deployment branch rule on the GitHub Environment `production`) |
| Stage variables / secrets | GitHub Environment secrets (`development`, `production`) |
| Release history | Actions → deploy-prod runs, and the repo's Environments page |

```
  PR opened ──► CI (blocking)
                 ├─ migration guard: old migrations untouched, new ones named + ordered
                 ├─ SQL test suites (Postgres 17)
                 ├─ throwaway Supabase: ALL migrations from zero + seed + db lint
                 └─ generated DB types == committed types
        │ merge
        ▼
  main ───────► deploy-dev (automatic)
                 db push → deploy all functions → drift = 0 → verify:rls
        │ you click "Run workflow"
        ▼
  CI on main fully green (all-checks) ──► deploy-prod (automatic)
                 plan (what will ship; skips if main already moved on) ──►
                 live plan → backup to R2 → db push → deploy all functions
                 → verify:prod · verify:env · no *_MOCK secrets · smoke query
                 → all checks green: web app from the SAME commit, same job
                   (build with prod settings, never the demo → wrangler deploy
                   opalswift-app → smoke: app shell, a tenant, this release live)
                 → summary

  deploy-web ── ⏸ APPROVAL ──► app-only release (same web steps), Run workflow or prod-web-* tag

  deploy-dev-web (automatic on app changes) ──► dev website on the dev database (see Dev website)

  every night ─► backup-prod (encrypted dump to R2) · rls-check (dev) · db-health (dev + prod)
```

---

## Rules

1. **Git is the only source of truth** for the schema and the Edge Functions.
   No schema edits in the Supabase dashboard, SQL editor, CLI or MCP on either
   project. Data fixes and one-time config rows (cron config, tenant bootstrap)
   are the exception — they are data, not schema — and go through a reviewed
   **prod task** ([PROD-TASKS.md](PROD-TASKS.md)), not the SQL editor. Only
   values that must never be in git (the encryption key) stay manual.
2. **Migrations are append-only.** Once a migration file is on `main` it is never
   edited, renamed or deleted. Fix forward with a new file. CI blocks the PR
   otherwise. New files: `YYYYMMDDHHMMSS_snake_case.sql`, newer than every file
   already on `main`.
3. **Every migration must be backward-compatible** (expand → deploy app → contract).
   The web app deploys separately, so for a while the *old* app runs against the
   *new* schema. So in one release you may add tables, nullable columns, columns
   with defaults, new functions. You may **not** drop or rename a column/table the
   live app still reads, or add a NOT NULL without a default. To remove something:
   release 1 stops using it in the app; release 2 drops it.
4. **Order: database first, then the app.** deploy-prod deploys the web app
   from the same commit, in the same approved job, only after the database
   deploy and all its checks passed, so app code never goes live before its
   migrations. App-only changes go out with deploy-web alone (see
   [Web stage](#web-stage)).
5. **Every `SECURITY DEFINER` function gets an explicit access tier.** Supabase
   grants EXECUTE on new functions to `anon` and `authenticated` directly, so
   `REVOKE … FROM PUBLIC` alone restricts nothing. Add the function to a tier in
   `supabase/security/definer-execute.json` (public / authenticated / service /
   internal) and `REVOKE`/`GRANT` to match in the same migration. CI fails
   otherwise (`supabase/tests/security/run.sh`).
   A definer function that exists on a hosted project but not in git (made in
   the dashboard, or by a Supabase feature) stops the hardening migration;
   `db-health` lists them nightly. `20261031235900` handles the two found on
   2026-11-01 (`rls_auto_enable` moved to `extensions`, unused
   `handle_new_user_v2` dropped) and is the one allowed out-of-order version
   (`scripts/ci/migration-order-exceptions.txt`).
6. **Never** `supabase db reset`, `seed*.sql` or `scripts/reseed-dev.sh` against a
   hosted project. The pipeline only ever runs `db push` (applies new migrations).
7. **Prod has no mock flags.** deploy-prod fails its checks if any `*_MOCK` or
   dev-only secret is set on prod (`supabase/edge-secrets.json`).
8. Secrets and values never go in git, logs, PRs or chat. Edge Function secrets
   live in each Supabase project; the pipeline only compares their **names**.

## What happens when…

**…a PR is opened.** CI runs. Jobs that only matter for database changes are
skipped (and count as passed) when the PR does not touch `supabase/**`. If the
types check fails, regenerate and commit: `pnpm db:reset-and-types:local`.

**…a PR is merged.** If it touched `supabase/**`, `deploy-dev` applies the new
migrations to dev, deploys every function, checks dev now matches `main`, and runs
the 37 RLS checks. Dev keeps its data and its mock flags.

**…you want it in production.** Nothing to do. Once a PR is merged and the whole
CI run on `main` is green (including every page of every kind of studio),
deploy-prod starts on its own and opens a GitHub issue assigned to the owner:
"Release abc1234 goes live at 10:15". She can release it at once, stop it, or do
nothing. After an hour with no answer, the full test (every page and form, on
desktop and on a phone in Hebrew) must pass, and then it goes live by itself:
backup, database, functions, checks, then the app. See [Release window](#release-window).

## Release window

Owner rule (16 Dec 2026): either she releases a change herself, or it goes live
by itself an hour later once the extra full test has passed.

| | What happens |
|---|---|
| She does nothing | After 60 min the full test must have passed; then it deploys. |
| **Release now** | Run → **Start all waiting jobs** → tick **production-release-window** → **I understand the consequences, start deploying**. Deploys at once. |
| **Stop it** | Run → **Cancel workflow**. Nothing changes; the next green merge brings a new release. |

The issue closes by itself with the outcome (live / stopped / failed /
included in a newer release that is already live).

### Release queue (23 Dec 2026)

Every merge starts its own release at once: its issue, its full test and its
hour all count from when CI on `main` went green, even while an earlier release
is still waiting. Only the last step queues:

- **One deploy at a time.** The `deploy` job alone is in the
  `supabase-deploy-prod` queue, shared with prod-task, prod-functions-cleanup
  and rotate-secrets (prod). Its `wait-turn` job first waits until none of those
  is waiting or running and no other release is deploying or queued ahead
  (`scripts/ci/release-queue.mjs wait-turn`). So a release never replaces a
  pending prod-task, and releases go out first come, first served.
- **Never backwards.** Right before deploying, a release already contained in
  what is live (a newer release went first, e.g. released early) is skipped,
  and its issue says "Included in release abc1234". "Live" is the newest
  deploy-prod run that deployed every part ("Every part of the release went
  out" passed). GitHub's production deployments are not used: deploy-marketing,
  deploy-web, backups, db-health and skipped or dry runs record them too
  (bug of 23 Dec 2026). Before skipping, prod's database is asked as well: if
  any of the release's migrations is not applied there, it deploys instead.
- **One commit per release.** Database, functions and web app still come from
  the same commit, in the same job.
- **Stop stops only that release.** Its changes are still in the next one, so
  the next release's issue lists "Includes changes from a release you stopped".
  If a release is stopped after a later issue was written, that later issue gets
  a comment and waits 15 minutes before deploying, so it can be stopped too.
- **What is waiting.** Each issue lists the other releases still waiting; all
  open "Release … goes live at" issues are the queue.

Small race left (same as before, much less likely): a prod-task started in the
seconds between `wait-turn` passing and the deploy queuing replaces that pending
deploy, which then shows as stopped in the next release's issue.

**One-time setup (owner):** GitHub repo → **Settings** → **Environments** →
**New environment** → name `production-release-window` → **Configure environment**
→ tick **Wait timer** → `60` minutes → **Save protection rules**. Leave Required
reviewers unticked and admin bypass allowed (that is the "Release now" button).
Until it exists the release still waits the hour, but cannot be released early.

**…every night.** A backup of prod goes to R2; RLS is checked on dev; the drift
check compares dev and prod with `main` and opens (or updates, or closes) a GitHub
issue labelled `db-drift`.

## How to deploy to prod by hand (rarely needed)

Every green merge to `main` already deploys. Use this only to re-run a release.

1. GitHub → **Actions** → **deploy-prod** → **Run workflow** → branch `main` → **Run workflow**.
   (Optional boxes: *dry_run* shows the live plan and writes nothing;
   untick *deploy_web* for a database-only release.)
2. Open the run. The **plan** job's summary lists the new migrations and changed
   functions since the last prod deploy.
3. The **deploy** job prints the live plan, takes a backup, applies the migrations,
   deploys the functions and runs the checks. If every check passed it then
   builds and deploys the web app from the same commit.
   The summary ends with a table of results. Green = done. Red = read which
   row failed; a failed database check means the app was not deployed.

Alternative trigger: push a tag `prod-2026-11-05` (any `prod-*` except `prod-web-*`)
on a commit that is on `main`.

A release by hand or by tag is refused, with the reason in the run, when:
- the commit's push CI on `main` hasn't passed, or is still running (start it again once it is green);
- the commit is older than what is live (prod never goes backwards: revert on `main` and release that).

The commit that is live may always be released again, to redeploy it when part of a release failed.
A *dry_run* only warns in both cases.

## Rollback

- **Default: fix forward.** Write a new migration that undoes or repairs the
  change, merge it, let it reach dev, run deploy-prod. This is the normal path and
  keeps git and prod in step.
- **Edge Function bug:** revert the commit on `main` and run deploy-prod; every
  function is redeployed from git.
- **Data damage / bad migration that destroyed data:** restore. On Pro, Supabase's
  daily backups (Dashboard → Database → Backups; and PITR if you enabled it) are
  the fastest route for a whole-project restore. Otherwise use the pre-deploy
  backup the pipeline took (R2 `predeploy/…`, named in the run summary) or the
  latest nightly. Procedure: [BACKUP-RESTORE-RUNBOOK.md](BACKUP-RESTORE-RUNBOOK.md).
  Per-tenant restores are in the same runbook.
- Rehearse a restore without touching any hosted project:
  `scripts/restore-rehearsal.sh <backup.tar.gz.gpg>` (needs Docker and the backup
  private key). CI rehearses it on made-up data; dates are in the runbook.

## DB health

**Nightly (GitHub, `db-health.yml`)** — one issue labelled `db-drift` collects
everything; it closes itself when all is well again.

| Check | Dev | Prod |
|---|---|---|
| Project running | ✅ Supabase API status — a paused dev is reported as *"Dev is paused — unpause it"* | Pro plan, does not pause |
| Migrations vs `main` | ✅ drift if anything is missing or unknown | ✅ unknown = drift; missing = "awaiting release" |
| Definer functions made outside git (not in `supabase/security/definer-execute.json`) | ✅ listed with owner, what calls them, body head (secrets redacted) | ✅ same |
| Security advisors (ERROR level) | ✅ | after every deploy-prod (summary) |
| RLS (37 checks) | ✅ `rls-check.yml` | — needs seeded data, so not on prod |
| Backup | — | ✅ `backup-prod.yml` |

**Dev is on the Free plan** (org `miriamrteller`): it pauses after ~7 days with
no activity, and a Free organisation can have only **2 active projects**. When
dev is paused, deploy-dev stops with that message and db-health reports it;
unpause in the dashboard (project → *Restore project*) and re-run. The daily
keepalive ping in backup-prod.yml usually prevents it.

**Weekly prod summary, on request:** ask the DB owner thread for a "prod health
summary". It is produced read-only through the Supabase connector: security and
performance advisors, migrations vs `main`, recent error logs, Edge Function
versions. Nothing is written.

## Drift

The `db-drift` issue means a hosted project and `main` disagree:

- *Applied on X but not in git* — someone changed the schema outside the
  pipeline. Find out what it was, write it as a migration (or undo it), and use
  `supabase migration repair` only with care. Never edit old migrations to match.
- *In git but not applied on dev* — deploy-dev failed or was skipped. Re-run it
  (Actions → deploy-dev → Run workflow).
- *Waiting for the next prod release* is not drift; it just lists what the next
  deploy-prod will apply.

## Edge Function limit (Free plan: 100 per project)

The Free plan allows at most 100 Edge Functions per project
([limits](https://supabase.com/docs/guides/functions/limits)). Functions that
are on dev but no longer in the repo still count, and deploy-dev then fails
with "Max number of functions reached". To clear them:

1. Actions → **dev-functions-cleanup** → Run workflow (main), `delete` empty.
   The run summary lists the dev-only functions; nothing changes.
2. Check that no open PR adds a function with one of those names.
3. Run it again with `delete` set to those names (comma-separated). It refuses
   any name that is in the repo on main or not on dev, and deletes nothing then.
4. Re-run deploy-dev.

Seen on 23 Dec 2026: at exactly 100 functions, deploys were refused too, even
when they added nothing new. Keep the repo below 100.

Prod has the same route: **prod-functions-cleanup** (same list-first, exact
names, refuses anything in the repo; same queue as deploy-prod and
prod-task). Deleting on live is the owner's call. Run it with names only after
the owner's yes, and only once the web build that no longer calls the function
is live.

## Secrets: who holds what

| Where | Name | What | Used by |
|---|---|---|---|
| Environment `production` (reviewer: owner; `main` + `prod-*` tags) | `SUPABASE_ACCESS_TOKEN` | Supabase token for the CI user, used to deploy functions and list secret names | deploy-prod |
| | `SUPABASE_PROD_DB_URL` | prod session-pooler URL incl. password | deploy-prod |
| Environment `production-nightly` (no reviewer; `main` only) | `SUPABASE_PROD_DB_URL` | same URL | backup-prod, db-health |
| Environment `development` (no reviewer) | `SUPABASE_ACCESS_TOKEN` | Supabase token | deploy-dev, db-health |
| | `SUPABASE_DEV_DB_URL` | dev session-pooler URL incl. password | deploy-dev, db-health |
| Repo secrets | `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` | backup bucket write | backup-prod, deploy-prod |
| Repo secrets (today) | `SUPABASE_PROD_DB_URL`, `SUPABASE_DEV_DB_URL` | already set; keep working until moved | all of the above |
| Cloudflare Worker `lead-email-ingest` | `CRM_INGEST_SECRET` | same value as the prod Edge secret; set by deploy-lead-email (rotate_ingest_secret) | lead email ([LEAD-EMAIL.md](LEAD-EMAIL.md)) |
| Each Supabase project | Edge Function secrets | `APP_URL`, `CRON_SECRET`, email, … (names in `supabase/edge-secrets.json`; see *Email transport* below) | Edge Functions at runtime |

Notes:
- An environment secret wins over a repo secret with the same name, so the
  workflows keep working while you move secrets.
- A **repo-level** secret can be used by a workflow on any branch. Moving the
  prod DB URL into the `production` / `production-nightly` environments (both
  limited to `main`) and deleting the repo-level copy means only code already
  merged to `main` can reach prod. That is the hardening step in the checklist.
- Supabase personal access tokens are not scoped: a token can do anything its
  user can in every organisation they belong to. Use a token made only for CI,
  so you can revoke it without touching your own sessions. Separate tokens for
  `development` and `production` make revocation independent; they do not reduce
  what each token can do.
- Compare secret names between dev and prod at any time (names only):
  `SUPABASE_ACCESS_TOKEN=… node scripts/ci/check-edge-secret-names.mjs --compare acmujrhavgbamdilzuew oogxajjanbyqhljxcmql`

**Email transport.** Prod needs exactly one working email transport, checked
by name on every deploy (`scripts/ci/check-edge-secret-names.mjs`):

| `EMAIL_TRANSPORT` | Must be set | Notes |
|---|---|---|
| `resend` (launch choice) | `RESEND_API_KEY` | no Cloudflare email names needed |
| `cloudflare` | `CLOUDFLARE_ACCOUNT_ID` + `CLOUDFLARE_EMAIL_API_TOKEN` | needs Workers Paid; per-tenant branded domains |
| not set | either of the above | Cloudflare wins when both of its names are set |

A transport set without its keys (e.g. `EMAIL_TRANSPORT=cloudflare` with only
`RESEND_API_KEY`) fails the deploy-prod checks: every email would fail. The
check learns which word `EMAIL_TRANSPORT` holds from the digest the Supabase API
returns, never from the value.

## Web stage

The web steps (`.github/actions/web-release`) build `apps/web` with prod
settings and deploy the Cloudflare Worker `opalswift-app` (`*.opalswift.com`,
`app.opalswift.com`). They run inside deploy-prod for a normal release, and
in `deploy-web` for an app-only release. Both jobs use the `production`
environment, so each run needs your approval once.

| How it starts | What it does |
|---|---|
| Inside deploy-prod, after the database checks pass | Builds and deploys that same commit, covered by deploy-prod's approval |
| Actions → deploy-web → Run workflow | App-only release from `main`. Tick **build_only** to build and check without deploying |
| Tag `prod-web-…` on a commit on `main` | Same as Run workflow |

It refuses to deploy when:
- `VITE_SUPABASE_URL` is not prod;
- the "publishable" key is really a secret key;
- `VITE_DEMO_MODE`, `VITE_DEV_TENANT_SUBDOMAIN` or any `*_MOCK` variable exists;
- the commit is not on `main`.

After deploying it checks that `app.opalswift.com` and one tenant host answer 200 and that the live
site serves this exact build.

**Rollback (app):** fastest is Cloudflare's own: Workers & Pages → opalswift-app → Deployments →
pick the previous version → roll back. To redeploy an older commit through the pipeline, put a
tag `prod-web-rollback-<n>` on it (it must be on `main`) and approve the run. Run workflow always
builds the tip of `main`.

**Lead email worker:** `deploy-lead-email` deploys `workers/lead-email-ingest` (prod only, owner
approves). See [LEAD-EMAIL.md](LEAD-EMAIL.md).

### Owner setup for the web stage (one time)

1. **Cloudflare API token**: dash.cloudflare.com → avatar → **My Profile → API Tokens → Create Token**
   → template **Edit Cloudflare Workers** → *Account Resources*: your account only; *Zone Resources*:
   `opalswift.com` only → **Continue → Create Token** → copy it.
2. **Account ID**: Cloudflare dashboard → **Workers & Pages** → right-hand column **Account ID** → copy.
3. GitHub → **Settings → Environments → production → Environment secrets → Add**:
   `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`.
4. Same page → **Environment variables → Add**, copying the values from your
   `apps/web/.env.production` (these are public by design: they are built into every page):

   | Variable | Required | Value |
   |---|---|---|
   | `VITE_SUPABASE_URL` | yes | `https://oogxajjanbyqhljxcmql.supabase.co` |
   | `VITE_SUPABASE_PUBLISHABLE_KEY` | yes | the prod **publishable** key (`sb_publishable_…`) |
   | `VITE_APP_ROOT_DOMAIN` | yes | `opalswift.com` |
   | `VITE_SENTRY_DSN` | no | Sentry DSN ([OBSERVABILITY.md](OBSERVABILITY.md)) |
   | `VITE_SENTRY_ENVIRONMENT` | no | defaults to `production` |
   | `VITE_PRIVACY_POLICY_URL`, `VITE_TERMS_URL`, `VITE_ACCESSIBILITY_STATEMENT_URL` | no | platform fallbacks; tenants' own links come from the database |
   | `VITE_ENABLE_SELF_SERVE_SIGNUP`, `VITE_ENABLE_FINANCE_WALKTHROUGH` | no | leave unset unless you want them on |
   | `SMOKE_TENANT_HOST` | no | defaults to `creativeballet.opalswift.com` |

   Do **not** add `VITE_DEMO_MODE` or `VITE_DEV_TENANT_SUBDOMAIN`; the workflow refuses to run with them.
   Source maps reuse the repo's `SENTRY_AUTH_TOKEN` / `SENTRY_ORG` / `SENTRY_PROJECT`.
5. Do **not** connect Cloudflare's Git builds (Workers Builds) to `opalswift-app`; GitHub is the only
   deployer, so the app never ships ahead of its migrations.
6. First run: Actions → deploy-web → Run workflow → tick **build_only** → approve. Then run it again
   without the tick.

## Dev website

`deploy-dev-web` builds the web app against the **dev** Supabase project and
deploys it to its own Cloudflare Worker, `opalswift-app-dev`, on Cloudflare's
free address `https://opalswift-app-dev.<account subdomain>.workers.dev`. It
runs by itself after every merge to `main` that touches the app
(`apps/web/**`, `packages/shared/**`, the lockfile), with no approval. Use it
to try changes before you release them.

```
  merge to main ──► deploy-dev      (database changes → dev database)
                └─► deploy-dev-web  (app changes → dev website, dev database)
  you release   ──► deploy-prod     (live database + live website)
```

**One address, a studio picker.** The live app finds the studio from the
address (`creativeballet.opalswift.com`). The free address has no per-studio
part, so the dev build turns on a picker (`VITE_DEV_STUDIO_PICKER`,
`apps/web/src/lib/devStudioPicker.ts`): the start page lists one test studio
per skin, and the choice is remembered in that browser. A thin bar on every
page shows which studio is open and has **Change studio**. `?studio=<name>`
in a link opens that studio; `?studio=app` opens the OpalSwift sign-up and
welcome pages.

- The list defaults to `creativeballet,lensstudio,velvetbeauty,artclass`
  (dance, photography, beauty, general). Set the `development` variable
  `DEV_STUDIOS` to change it. A studio missing from the dev database shows as
  "Not in the dev database yet".
- The fake data is the dev database's own test data (`supabase/seed*.sql`).
  `pnpm seed:dev -- --all-skins` adds the skin test studios, from a computer
  set up for dev ([HANDOVER.md](HANDOVER.md)). The pipeline never seeds.
- Limits on dev: links that name a studio's own address (emails sent from dev,
  "go to your studio" links) point at `<studio>.<root>` and do not open on the
  dev website; use the picker. Sign-in is per browser, shared by every studio
  on the dev address.
- It never touches the live Worker `opalswift-app` or its routes: the job
  writes a config of its own with no routes, and refuses to run if the build
  points at the prod project. The production release refuses
  `VITE_DEV_STUDIO_PICKER`, so a live build never has the picker.
- The two dev jobs run side by side, so for a minute after a merge with both a
  migration and app code the dev site may run ahead of the dev database.
- Run it by hand any time: Actions → **deploy-dev-web** → **Run workflow**.
- Until the setup below is done, the job skips with a notice.

### Owner setup for the dev website (one time)

1. **Cloudflare token for dev.** dash.cloudflare.com → **My Profile → API
   Tokens → Create Token → Create Custom Token** → name `github-dev-web` →
   *Permissions*: **Account · Workers Scripts · Edit** → *Account Resources*:
   your account → **Continue to summary → Create Token** → copy it. This is its
   own token: do not reuse the production one.
2. **GitHub** → **Settings → Environments → development**:
   - **Environment secrets → Add**: `CLOUDFLARE_DEV_API_TOKEN` (step 1) and
     `CLOUDFLARE_ACCOUNT_ID` (the same account id as production).
   - **Environment variables → Add**:

     | Variable | Value |
     |---|---|
     | `VITE_SUPABASE_URL` | `https://acmujrhavgbamdilzuew.supabase.co` |
     | `VITE_SUPABASE_PUBLISHABLE_KEY` | the **dev** publishable key (`sb_publishable_…`): dev project → Project Settings → API Keys |
     | `DEV_STUDIOS` | optional; the picker's list (see above) |
     | `VITE_SENTRY_DSN` | optional; errors are tagged `development` |

     Do not add `VITE_DEMO_MODE`; the job refuses it.
3. GitHub → **Actions → deploy-dev-web → Run workflow** → branch `main`. The
   run summary shows the dev address.
4. **Sign-in links on dev.** Supabase → **dev** project → **Authentication →
   URL Configuration** → under *Redirect URLs* **Add URL**
   `https://<the dev address>/**` → **Save**. Leave *Site URL* as it is.
5. **Enquiry forms on dev**: nothing to do. Every deploy-dev-web run sets the
   dev project's `CRM_CONTACTS_ALLOWED_ORIGIN` to `https://<the dev address>`
   (step "Dev enquiry forms accept the dev address"), so the dev enquiry form
   is never refused.

## Owner setup (one time)

Only you can do these. Nothing here needs to be pasted into chat.

**1. Supabase CI token**
supabase.com → your avatar (top right) → **Account preferences** → **Access Tokens**
→ **Generate new token** → name `github-ci` → **Generate** → copy it (it is shown once).

**2. GitHub environment `production`**
GitHub repo → **Settings** → **Environments** → **New environment** → name
`production` → **Configure environment**:
- **Required reviewers**: leave unticked (16 Dec 2026: releases go out on their
  own after a fully green CI run; the deployment branch rule below is what keeps
  every other branch out).
- **Deployment branches and tags** → *Selected branches and tags* → **Add
  deployment branch or tag rule** → *Branch* `main` → Add; again → *Tag* `prod-*` → Add.
- **Environment secrets** → **Add environment secret**:
  - `SUPABASE_ACCESS_TOKEN` = the token from step 1
  - `SUPABASE_PROD_DB_URL` = the same value as the existing repo secret of that name
    (`postgresql://postgres.oogxajjanbyqhljxcmql:<prod DB password>@aws-0-eu-central-1.pooler.supabase.com:5432/postgres`,
    password from your password manager)
- **Save protection rules**.

**3. GitHub environment `development`**
Settings → Environments → **New environment** `development` → add secret
`SUPABASE_ACCESS_TOKEN` = the token from step 1. (`SUPABASE_DEV_DB_URL` is
already a repo secret; nothing else needed.)

**4. Supabase Pro**
supabase.com → organisation **OpalSwift** → **Billing** → change plan to **Pro**.
Optional afterwards: project → **Database** → **Backups** → enable PITR.

**5. Recommended (5 minutes): make the PR checks required**
Settings → **Branches** → rule for `main` → *Require status checks* → add
`migration-guard`, `workflow-lint`, `verify-env`, `sql-tests`, `local-stack`, `definer-drift`, `web-deploy-dry-run`.

**6. Optional hardening (later)**
After the first nightly run, Settings → Environments → `production-nightly`
(created automatically) → *Deployment branches* `main` → add secret
`SUPABASE_PROD_DB_URL`. Then delete the **repo-level** `SUPABASE_PROD_DB_URL`
(Settings → Secrets and variables → Actions).

**Also check once:** in the Supabase dashboard of the **dev** project → Project
Settings → Integrations → GitHub. Preview branches for PRs are fine to keep. If
"Deploy to production" is on, it also pushes migrations to dev on merge; this is
harmless (deploy-dev retries once and finds nothing to apply), but one deployer is
cleaner, so you may turn it off.

## First prod release

Prod has 34 migrations; `main` has 40. The 6 pending ones are exactly the list in
[PHOTOGRAPHER-BETA-SUPABASE.md](PHOTOGRAPHER-BETA-SUPABASE.md) (checked read-only
on 2026-11-01), plus the security-hardening migration once that PR merges.
Prod will host Creative Ballet Academy (`creativeballet`, offline payments only,
no payment provider, invoicing off) and, later, the photographer beta tenant.

1. Merge this pipeline PR and the security-hardening PR; do the owner setup above.
2. deploy-prod with **dry_run** ticked → approve → the live plan must list only
   the expected migrations.
3. deploy-prod for real → approve. Migrations and all functions go out.
   **Expect the verify:prod row to be red** this time: there is no encryption
   key, Edge secrets or tenant yet. That red is the list of what is missing.
4. Encryption key: the owner generates it (`openssl rand -base64 32`), stores it
   in the password manager, and runs the one-line `INSERT` from GO-LIVE-PLAN.md
   in the prod SQL editor themselves. The key never goes into chat or git.
5. Edge secrets (PHOTOGRAPHER-BETA-SUPABASE.md Part 2 step 6; no `*_MOCK`).
6. Bootstrap the owner and the `creativeballet` tenant with the trigger dance in
   HANDOVER.md — owner approves each step.
7. deploy-prod once more. Nothing is pending; every check must now be green.

## Keeping CI minutes down without skipping checks

CI (`.github/workflows/ci.yml`) has one `checks` job that always runs: the
migration guard, `verify:env`, actionlint, the pipeline script tests, and the
decision about which suites a change needs (`scripts/ci/classify-changes.mjs`).

- A suite is skipped only when every changed file is on its skip list. Docs
  (not `docs/legal`, which the app bundles) and `apps/marketing` skip the app and
  database suites; `apps/web/**` skips the Edge Functions. Anything else, a
  workflow or `scripts/ci` change, or a manual run, runs everything. A skipped
  job counts as passed for branch protection.
- After a merge, a push to `main` whose exact file tree already passed on its PR
  reuses that result (`scripts/ci/tested-tree.mjs`): the PR run must be this
  repository's `ci.yml`, not from a fork, fully green, with every suite the push
  needs concluded success. Otherwise everything runs. Run CI by hand
  (*Run workflow*) to force a full run.
- A manual run is the full regression test. Owner rule, 23 Dec 2026 (replaces
  the 17 Dec one): a bug fix merges once its own test and the PR checks are
  green, and the full regression runs on `main` straight after (see "Bug fixes"
  in CLAUDE.md). On top of every suite, its every-page test runs on phone
  in Hebrew (`Mobile Chrome (RTL)`) as well as desktop, as the release test in
  `deploy-prod` does.
