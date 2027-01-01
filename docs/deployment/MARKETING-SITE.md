# Marketing site (opalswift.com)

**Written:** 2026-11-01 · Workflows: `deploy-marketing.yml`, `marketing-ci.yml`

## What it is

`opalswift.com` (the apex domain, no subdomain) is the public marketing site:
plain static HTML in Hebrew (default) and English (toggle in the top bar),
with a home page, a "skins" page and one page per industry.

- Hosting: Cloudflare **Pages** project **`opalswift-il`** (`opalswift.com` is a
  CNAME to `opalswift-il.pages.dev`). It was first created by
  Direct Upload with no Git connection; since 2026-11-01 the source lives here.
- The product app is something else: the Worker `opalswift-app` on
  `app.opalswift.com` and the studio subdomains (`apps/web`, `deploy-web.yml`).

```
apps/marketing/
  public/      every file the site serves (HTML, topbar.js, images)
  functions/   Cloudflare Pages Functions (server code): api/contact.js
  test/        unit tests for the functions (never inside functions/)
  package.json wrangler as a pinned devDependency; `test` script
```

The files in `public/` were copied unchanged from the live site on
2026-11-01. The site has no robots.txt, sitemap.xml, favicon.ico, `_headers`
or `_redirects` (unknown paths fall back to the home page). Fonts load from
Google Fonts.

## "Try it free" buttons

Every "Try it free" / "נסו בחינם" button goes to `https://app.opalswift.com/signup`
(industry pages add `?from=<page>`, for example `?from=photographer`).
- Self-serve signup **on** (see [SELF-SERVE-SIGNUP.md](SELF-SERVE-SIGNUP.md)): the app opens
  `/create-studio?from=<page>` and the setup wizard starts with that studio type chosen.
  The same `?from=` tag is saved on the new studio and shown on its HQ lead.
- Self-serve signup **off**: the app sends the visitor to OpalSwift HQ's enquiry form, which files a lead.

The contact form below stays on the home page for questions.

## The email box

On the first screen of the home page and of the 18 business pages, `public/start-box.js` puts an
email box in place of the main button (`.hero-cta`). Without JavaScript the plain button stays.

1. An empty box opens sign-up, as the button did. A mistyped email is pointed out on the page.
2. An email goes to **`/api/start`** (`functions/api/start.js`), which files it in OpalSwift HQ's
   Leads through `crm-lead-ingest` (`signup`), with the page, the language and the optional tick
   for news. Settings: the same `HQ_LEAD_INGEST_URL` and `CRM_INGEST_SECRET` as the contact form.
3. Sign-up opens with the email filled in, after 2.5 seconds at the latest even if saving fails.
   The email travels after the `#`, so it is never in a server log.

One person is one lead (`supabase/functions/_shared/platform-hq-leads.ts`): "left an email", then
"asked for the sign-up link", then "studio open until …", then won. HQ gets a "New lead" email for
someone new and "Lead came back" for someone it already had, once a day at most for each person.

- **The tick** is optional and starts empty. Its words are
  `signup_lead.news_consent` in `packages/shared/src/i18n/copy-en.json` and `copy-he.json`; change
  `NEWS_CONSENT_VERSION` (`signupLead.ts`) whenever they change. Each yes is a
  row in `consent_records`. Only people who ticked get news, and the one reminder the day after
  (`_shared/signup-reminder.ts`, sent by the daily `run-platform-billing` job, never on Shabbat or
  a holiday).
- **Spam:** another site, the hidden field, or no believable time on the page: answered as saved,
  and dropped. `crm-lead-ingest` runs the shared spam check, skips the team's own addresses, and
  stops at 300 new sign-up leads an hour. There is no picture puzzle.
- **A new business page** needs `<script src="/start-box.js" defer></script>` and its place in
  `SIGNUP_PAGES` (`signupLead.ts`) with a name in both `signup_lead.page` lists. `test/start.test.mjs` fails until both are there.

## The founders page

`opalswift.com/founders` (`public/founders.html`, `founders.js`) is for people who were sent its
link: no page links to it, it is not in the sitemap and it says `noindex` (`UNLISTED` in
`scripts/seo-source.mjs`). Add `?lang=en` or `?lang=he` to the link to fix its language.

It posts to `/api/start` twice: the email as soon as it is typed (the page says so beside the
field), then the name, phone and ticks with the button. Both are one lead in HQ, "Founders page:
left an email, didn't finish", then "signed up and agreed to the privacy policy", each with its own
alert email. News goes only to people who ticked that box. The automatic free-trial reminder leaves
these people out, because it states the public price.
The page promises no place: places are confirmed by email, and a studio's free days are set by hand
in Platform.

## The contact form

The beta signup form on the home page (`#contact-form`) sends `name`,
`email` and `message` as FormData to **`/api/contact`**, a Pages Function:
`apps/marketing/functions/api/contact.js`.

It emails each signup to **hello@opalswift.com** (Cloudflare Email Routing
forwards that to the owner's Gmail) through **Resend**, from
`no-reply@opalswift.com`, with Reply-To set to the person's email and the
subject `OpalSwift beta: <name>`. It answers `{ok:true}`, or
`{ok:false,error}` with a 4xx/5xx status (the page only checks the status).

First it files the enquiry as a lead in **OpalSwift HQ's Leads**
(the `hq` studio, channel *website*; name, email, and the message as the
note) by calling the Supabase Edge Function `crm-lead-ingest`
server-to-server with `CRM_INGEST_SECRET`. If that function's spam check
says `spam`, no email is sent and the visitor gets 422 with a message to
check their name and message. Otherwise the email decides the answer: if
it went out, the visitor sees success even if filing the lead failed, and the
failure is logged (status only). Without the two lead settings below, or
before the `hq` studio exists (the function answers 404), only the email is
sent. Each submission carries its own id, so a retried call never makes a
second lead; a returning visitor's enquiry is added to their open lead.

Checks: POST only (405 otherwise), FormData or urlencoded only, same-site
`Origin`, body ≤ 16 KB, all three fields required, name ≤ 100, email ≤ 254
(and email-shaped), message ≤ 4000 characters.

Spam traps (answer success, send nothing, file nothing):
- a hidden `website` field on the form (also `company` and `url`), which bots fill in;
- `shown_at`, set by the page when the form appears: missing or unreadable (a script posting
  straight to `/api/contact`), or sent less than 3 seconds later, is a script. The page always
  sets it, so the form needs JavaScript; a visitor without it is treated as a bot.

Then `crm-lead-ingest` runs the shared spam check
(`supabase/functions/_shared/crm-contract/lead-spam.ts`, the same one the
studios' own enquiry forms use): digits in the name, letters glued to a run
of digits, keyboard mashing, an address imitating opalswift.com, and "get
listed on Google" pitches. There is no per-visitor rate limit (that would
need storage); a Cloudflare rate-limiting rule for `/api/contact` would add one.

Logs never contain the API key or the submission, only status codes.

**Settings on the Pages project** (Cloudflare → Workers & Pages →
opalswift-il → Settings → Variables and Secrets, *Production*):

| Name | Type | Value |
|---|---|---|
| `RESEND_API_KEY` | Secret | a Resend API key, permission "Sending access", domain opalswift.com |
| `CONTACT_TO` | Text, optional | another recipient; default `hello@opalswift.com` |
| `HQ_LEAD_INGEST_URL` | Text, optional | `https://<prod project ref>.supabase.co/functions/v1/crm-lead-ingest` |
| `CRM_INGEST_SECRET` | Secret, optional | the **same value** as the prod Supabase Edge Function secret `CRM_INGEST_SECRET` |
| `HQ_SUBDOMAIN` | Text, optional | the studio that receives the leads; default `hq` |

`deploy-marketing` refuses to deploy if `RESEND_API_KEY` is missing.

History: until 2026-11-01 the live site ran a function whose source was
never in git, and the project had no variables, so where it sent signups is
unknown. This function replaces it.

Tests: `pnpm -C apps/marketing test` (Node's built-in runner, `fetch` mocked).
Test files live in `apps/marketing/test/`, never in `functions/` (every file
there becomes a public URL).

## Header and footer "Sign in" link

Every page links to the app (`https://app.opalswift.com`): "כניסה" / "Sign in"
in the header, next to the main button, and "כניסה לחשבון" / "Sign in to your
account" at the bottom of the footer. The beta button stays the main
call-to-action.

- Header: `index.html` has its own header; the other pages get theirs from
  `public/topbar.js` (one place for 19 pages).
- Footer: the line just before `</footer>` in every page (`.foot-signin`).

## Legal pages (/terms, /privacy, /accessibility)

Generated from `docs/legal`, which stays the source of truth:

| Page | Source |
|---|---|
| `/terms` | `01-platform-terms.{he,en}.md` |
| `/privacy` | `04-opalswift-privacy-policy.{he,en}.md` |
| `/accessibility` | `06-accessibility-statement.opalswift.{he,en}.md` (OpalSwift's own; the file without `.opalswift` is the per-studio template) |

Each page holds both languages and follows the site's language toggle. The
generator (`apps/marketing/scripts/build-legal.mjs`):
- leaves out the internal "Draft, not legal advice" header and the drafting
  notes after the last `---` (sources, notes for the lawyer);
- fills only the contact email (hello@opalswift.com) and the "Last updated"
  date (`PUBLISHED` in the script);
- shows every other `[[placeholder]]` as a yellow "to be completed" mark,
  with a note at the top of the page;
- links `/terms` ↔ `/privacy` ↔ `/accessibility`; links to unpublished docs
  (the DPA, the studio privacy template, the security procedure) become plain text.

To change the text: edit the Markdown in `docs/legal`, then run
`pnpm -C apps/marketing build:legal` and commit both. `marketing-ci` fails
if the pages and the Markdown differ. When the text changes, also update
`PUBLISHED` (the "Last updated" date) in the script.

Every page's footer links to Terms · Privacy · Accessibility.

## Search and link previews

Each page's `<title>`, search description and link-preview tags are built from
`apps/marketing/scripts/seo-source.mjs` (English and Hebrew) by
`npm run build:seo`, which also writes `public/sitemap.xml`. Edit the source
file, never the block between the `seo:start` / `seo:end` markers. The page
script switches the title and description with the page language; previews
(WhatsApp, LinkedIn) are in English, the site's default. `public/robots.txt`
points search engines to the sitemap, and `public/og-image.png` is the preview
picture (logo and words only, no people). The legal pages are in the sitemap
but keep the titles `build-legal.mjs` gives them.

Owner step, once: add `opalswift.com` to Google Search Console
(https://search.google.com/search-console, Add property, Domain), confirm it
with the DNS record Google shows (Cloudflare, DNS, Records, Add record), then
Sitemaps, enter `sitemap.xml`, Submit.

## Blog (/blog, /en/blog)

Articles live in `apps/marketing/blog/posts/<slug>/` (Hebrew, English, cover;
rules in `apps/marketing/blog/README.md`). `scripts/build-blog.mjs` writes the
pages into `public/blog/` and `public/en/blog/` **at deploy time** (both folders
are git-ignored) and adds them to the sitemap. Every article is built, scheduled
ones too, and the site shows each one **from its publish time** (Israel time)
without another deploy: the Pages Functions (`server/blog-schedule.js`) answer
404 for a page whose time hasn't come (`/blog/schedule.json`) and leave out the
list cards, author links and sitemap lines wrapped in `<!--at:TIME-->…<!--/at-->`
until then. The Hebrew list, RSS and related posts read the times from
`/blog/file-posts.json`. This is why `_routes.json` includes `/en/blog` and the
author pages. (27 Dec 2026: an article due at 08:00 waited because GitHub never
started the scheduled deploy; `test/blog-on-time.test.mjs` serves a built site
before and after an article's time and fails if any page shows it early or
needs a deploy to show it.)

`deploy-marketing` also runs on a schedule (05:23, 06:23, 09:23, 15:23, 16:23,
19:23, 22:23 UTC). It is now only a check: it deploys if `/blog/live.json` on the live
site lacks a due article (only when the last push deploy failed), or if the launch
offer in the live pages isn't today's (below), and after a
deploy "Blog articles are live" fails the run unless every due article answers
in both languages. GitHub can delay scheduled runs under load and drop some
([docs](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule)),
which no longer delays an article.
Articles are added in batches through one PR, which means one CI run per batch
rather than one per article. PR CI and the deploy run
`build-blog.mjs --check`, which fails on a missing language or cover, lawyer
marks, provider names, prices (until launch), and missing sources.

## The blog app endpoint

The owner's blog-writing app sends finished posts to `POST https://opalswift.com/api/blog`
(`apps/marketing/functions/api/blog.js`). That Pages Function passes the request on to the
`crm-lead-ingest` Edge Function (`supabase/functions/crm-lead-ingest/blog.ts`), which checks the
app's `X-Zippy-Secret` header and saves to `blog_posts`, `site_settings` and the public
`blog-covers` storage bucket (migration `20261226215409_blog_app_posts.sql`).

- **The secret is never stored by us.** Only its SHA-256 is in `blog.ts`. To change it: make a new
  secret in the app, put its SHA-256 in `BLOG_APP_SECRET_SHA256`, merge. Nothing to set in Cloudflare
  or Supabase.
- **Actions:** `{"ping": true}`, a post (create or update by slug), `{"action":"delete","slug"}`,
  `{"action":"settings_get"}`, `{"action":"settings_set","items":[...]}`.
- **Our own articles win.** A post can't take the address of a live file article (409).
- **No Edge Function place used:** folded into `crm-lead-ingest` (the project is at its limit).

## The AI assistant link

`POST /api/agent/<key>` (`apps/marketing/functions/api/agent/[key].js`) is a studio's private, read-only Finance link for its own AI assistant (ChatGPT, Claude or Grok connect to it as a remote MCP server). It passes each request to the `owed` Edge Function (`supabase/functions/owed/agent.ts`) with the key in `X-Agent-Key`, and keeps no secret. Only POST; GET answers 405. Studios make and switch off links on Finance; the rules are in `packages/shared/src/agentLink.ts`.

- `AGENT_FUNCTION_URL` (optional, Pages variable): the owed function's agent address. Default: the live project's. Set it to the dev project's address on the dev site.
- Each read is one Pages Function request (counts toward Cloudflare's daily limit, see `public/_routes.json`). A studio gets at most 300 reads a day.

## How to edit

1. Branch from `main`, edit files in `apps/marketing/public/`.
   Every visible text has a Hebrew and an English version: the element's
   `data-he` and `data-en` attributes. Edit both (and the element's text,
   which is the Hebrew shown before the script runs).
2. Check links locally: `node scripts/ci/check-marketing-links.mjs apps/marketing/public`
   (errors = a link to a file that doesn't exist; warnings = an `#anchor`
   not on the page).
3. Open a PR. `marketing-ci` runs the same check and the function tests.
4. Merge. Deploy starts automatically (below).

Add new pages and images under `public/`. Anything else in `apps/marketing`
outside `public/`, `functions/`, `test/` and `scripts/` fails `marketing-ci`.

## How it deploys

```
merge to main touching apps/marketing/**   (or Actions → deploy-marketing → Run workflow)
  └─ check: /api/contact function present? links OK? function tests pass?
       └─ deploy (environment "production") ── ⏸ OWNER APPROVES ──►
            RESEND_API_KEY set on the Pages project?
            wrangler pages deploy public --project-name=opalswift-il --branch=<production branch>
            → smoke: home page 200, release.txt == this commit, /api/contact answers
```

- wrangler comes from `apps/marketing/package.json` (`pnpm exec wrangler`),
  never `wrangler-action` and never `npm install`.
- The deploy writes `release.txt` (the commit id) into the upload; it is not
  committed. The smoke check reads `https://opalswift.com/release.txt`.
- Every script and stylesheet gets its fingerprint in its address at deploy
  (`scripts/asset-versions.mjs`, not committed), so a returning visitor gets a changed
  file, for example new prices, at once.
- **The launch offer is written into the pages at deploy** (`scripts/joining-price-pages.mjs`,
  not committed), because search engines, link previews and browsers that block scripts never
  run `joining-price.js`. Every date, amount and word still comes from that one file. In a
  browser it first puts the page's normal words back, then shows the offer of today's date, so
  visitors change over at midnight in Israel by themselves; the page's own text follows with the
  22:23 UTC scheduled run, which deploys when the live page's offer isn't today's. The deploy
  ends by checking the live page's own text.
- The deploy reads the project's production branch from the Cloudflare API
  and deploys to it (any other branch name would make a preview deployment
  that never reaches opalswift.com). The run summary shows which branch.
- **Example studios during a release.** A release reaches Cloudflare's locations over several
  seconds, so a visitor can get an example studio's new page before its files. `public/try/404.html`
  makes a missing file under `/try/` a real 404 that browsers don't keep (without a `404.html`,
  Pages answers with the home page and 200, and the browser kept that in the script's place). The
  example studio's `reopen.js` then asks for its files again without the browser's own copies, and
  opens the page again, until they are there. A page's own file that isn't there yet is waited for the
  same way (`src/lib/staleBuildReload.ts`): the page stays on "Loading" and opens again. Every release also puts the example studios' files at a
  new address (`assets/<commit>/`), so a wrong copy a browser kept is never used again. The smoke check
  asks for a missing file; `marketing-ci` (job `example-studios`) opens every example studio with a
  file missing.
- Secrets: `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` in the
  `production` environment (the same ones deploy-web uses).

### Which Cloudflare account

The project name is set once, as `PAGES_PROJECT` at the top of
`deploy-marketing.yml`. The account is whatever `CLOUDFLARE_ACCOUNT_ID` in
the `production` environment says (the same account as `opalswift-app`).

If the deploy says **"Pages project opalswift-il not found in this
Cloudflare account"**, the project lives in a different Cloudflare account.
To find it: log in to Cloudflare, use the account switcher (top left), and
open Workers & Pages in each account until `opalswift-il` shows up. Then either:
- move the site into the main account: create a Pages project there
  (Direct Upload, any name), set `PAGES_PROJECT` to that name, deploy, then
  move the `opalswift.com` custom domain to it; or
- deploy to the other account: a token and account ID from that account,
  as separate secrets (this workflow would need a small change to use them).

### Cloudflare token permission

The token was made from the "Edit Cloudflare Workers" template, which does
**not** include Pages. Add, in Cloudflare → My Profile → API Tokens → (the
token) → Edit → Permissions:

> **Account · Cloudflare Pages · Edit**

Keep the existing permissions. The token value doesn't change, so the GitHub
secret stays as it is. Without this, the deploy step fails with an
authentication error (code 10000).

## How to roll back

Fastest (no Git needed): Cloudflare dashboard → **Workers & Pages →
opalswift-il → Deployments** → on the last good deployment, **⋯ → Rollback to
this deployment**. That is instant and includes that deployment's functions.

Then fix forward in git (revert the PR) so the next deploy doesn't bring the
bad version back.

## Known issues on the live site (copied as-is)

- `designer.html`, `driving-instructor.html`: "Join the Beta" / "Pricing"
  links point to `#pricing`, which isn't on those pages, so they do nothing.
- `classes.html`, `photographer.html`: an SVG uses `url(#g1)`, a gradient not
  defined on that page.
