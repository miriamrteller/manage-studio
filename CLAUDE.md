# CLAUDE.md

OpalSwift (manage-studio): React app in `apps/web`, Supabase in `supabase/`, shared code in `packages/shared`.

## Read first

Read this whole file, then the one for what you change. Some sessions don't load them, so open them yourself:
`.claude/rules/database.md`, `.claude/rules/server.md`, `.claude/rules/screens.md`, `.claude/rules/pipeline.md`.
Newer owner decisions win over older ones. If two rules disagree, ask the owner.

## Always

After each rule: what stops a change that breaks it. A question is one of the six in the pull request template.

1. **Studios never mix.** Every table has row security. Server code that uses the service key names the studio in every read and save. [check, for the tables: `supabase/tests/studio-separation/run.sh`; question, for the server: Bad input]
2. **No failure is ignored.** Look at `error` on every database call. If a read about money, access or consent fails, stop; never carry on as if it were empty. [check: `scripts/ci/code/ratchets.mjs`, `scripts/ci/code/unwatched-promises.mjs`]
3. **Once means once.** Anything that charges, records money, makes a document or sends a message is safe to run twice and at the same time: a key saved with a unique rule in the database. [question: Twice]
4. **Every outside call has a time limit**, and says what happens when it runs out. Never retry a charge whose result is unknown. [check: `scripts/ci/code/ratchets.mjs`]
5. **Lists are complete.** Page through, or set a limit on purpose and say so on the screen. [check: `scripts/ci/code/ratchets.mjs`]
6. **Check input on the server** with a schema. The screen's own check is only a help. [question: Bad input]
7. **Private details stay private.** No names, emails, phones, health notes or keys in code, tests, logs, issues, pull requests or AI prompts. The repo is public. [question: Private details]
8. **Money is whole agorot. Dates use the studio's time zone.** Both through `packages/shared`. [check: `apps/web/src/__tests__/single-source-of-truth.test.ts`]
9. **Every new feature has tests** for the normal way, a refusal, a failure and a second press. [question: Tests]
10. **WCAG 2.2 AA**, English and Hebrew, phone and computer. [check: `apps/web/e2e/accessibility-compliance.spec.ts`]
11. **Nothing a person typed is ever lost.** [check: `apps/web/src/__tests__/kept-typing-guard.test.ts`]
12. **Keep it simple.** Use what exists before adding a function, table or package. No unasked extras.
13. **Risky changes get a second look.** Money, sign-in, privacy and database changes are read by a fresh session before merging. [question: Second look]
14. **Only write what is checked and true** (owner, 30 Dec 2026). Before writing any words a person reads (screen, email, guide, website), read the code that makes them true, in English and Hebrew. "You can change this later" or "in Settings" stands only beside something that really can be changed there. What can't be changed (web address, invoicing provider, type of business) is said before the person chooses. [check: `apps/web/src/__tests__/true-words-guard.test.ts`]

## How we work (owner)

- Show the place and the flow, and get a yes, before building anything people will see.
- Finished means tested, on, and live. No separate switch-on. On dev, everything is on.
- A release changes code only, never live data.
- A question unanswered for 1 hour: go with the recommendation and say so. Never for paying, sending to people or anything that can't be undone.
- Never remove a place an action can be done now; only add one.
- Nothing may block a payment, and nothing may depend on switching off an internet filter.
- Ask people politely and briefly. British spelling. Natural Hebrew, not word for word.
- Say nothing about a provider that its own documents don't confirm. Claim no feature before it is live.
- Newest decision wins: when the owner decides again, change the rule here in the same pull request.

## Product rules (owner)

- **Prefill everything we can.** Any field whose value OpalSwift already knows (from the studio, the person, a previous signed form, the class, the season, etc.) must be prefilled and editable, never asked blank. Fully inferable settings are hidden behind "Details we filled in for you".
- **Fewest steps possible to payment** (owner, 11 Nov and 23 Dec 2026), for every way of working: classes, projects, appointments, packages and anything else. The studio asks for money in as few taps as possible ("Ask for a payment" on the client's page and in Owed to you, or one button where the flow already knows what is owed). The client pays from a secure link that opens their own payment: no sign-in, nothing to fill in again, nothing in front of Pay. `fewest-steps-to-payment.test.ts` guards it.
- **Never block the flow.** Warnings, reminders and notices are informational and dismissible. Don't add required ticks or extra steps unless the owner asked for that specific step.
- **No images of people, anywhere:** icons, illustrations, avatars, demo data, marketing.
- **The lawyer list holds only real questions** (owner, 26 Dec 2026: "a lawyer needs to ok real things not nonsense details"). Add an item to `docs/legal/AWAITING-LAWYER-REVIEW.md`, and mark the passage `[[LAWYER: confirm]]` (`[[ACCOUNTANT: confirm]]` for tax), only when a lawyer or accountant must decide something: new personal data, purpose or provider; a new right or duty (refunds, cancelling, consent, signing, liability, what is shown before paying); a public claim about law, tax or security; tax facts. Not for renames, wording-only changes, text already in the documents, or unbuilt plans. Join an existing item when the subject is there; otherwise use the next free L (lawyer) or A (accountant) number. The rule is at the top of that file.
- **Only one current copy of any document.** Generated outputs (e.g. the lawyer pack) replace old versions, and superseded copies are deleted (git keeps history).

## New features (owner, 16 Dec 2026)

- **Breaking changes are flagged at planning.** Every feature plan (and the UI/flow shown to the owner for a yes) answers: "Will this change something studios already rely on (a flow, a price, a page they use, a setting)?" If yes, say so at the top of the plan as a warning, with what studios must do. That entry gets `needsAction: true` in the release list.
- **Every new feature studios will notice goes on the release list**: an entry in `packages/shared/src/releases.ts` with the day it goes live, and short notes in EN and HE (`whats_new.items.<id>`). Show the feature only when `useIsReleased()('<id>')` is true, so studios with "Get new features early" off get it on the 1st of the next month. Fixes are not listed and never wait.

## Code rules

- **Single source of truth.** Every value is stored once and every rule (prices, amounts, formatting) is written once, in `packages/shared`, and used from there. See `docs/architecture/SINGLE-SOURCE-OF-TRUTH.md`; `single-source-of-truth.test.ts` guards it.

## Bug fixes (owner, 23 Dec 2026)

**Fix the root cause, not the symptom** (owner, 24 Dec 2026). Whenever a problem is found, find why it happened and fix that, so it can't come back another way. Don't patch around it. The one exception: for a **Critical** bug (scale below), a quick patch that stops the immediate harm may go in first. The full root-cause fix is then prepared straight away and follows it, and the patch PR says so.

**Tell the studio** (owner, 27 Dec 2026). When a bug is confirmed for a studio that reported it or was affected, send it the bug notice, and the fix PR adds its issue number to `FIXED_BUGS` so "fixed" goes once it's live: `docs/deployment/BUG-EMAILS.md`.

**Order, for every bug:** the fix with its own test, then green PR checks, then merge, then the full regression on `main` (manual CI run) straight after, then the prevention PR. Missing prevention never holds up a fix.

**A fix is held only if it causes a new bug that is as bad as the old one, or worse.** A less serious new bug doesn't hold it: log it and fix it straight after. Compare the two on this scale:

1. **Critical:** money is wrong or lost, data is lost, private data is shown to the wrong person, or people can't sign in, book or pay.
2. **High:** a main flow is broken for a studio or its clients, with no way round it.
3. **Medium:** something is wrong or missing, but there is a way round it.
4. **Low:** wording, looks, or something rarely used.

**Prevention PR (straight after the fix):**
- Say why the bug wasn't caught.
- Add a check that catches that *kind* of bug, not only this one case. Prefer one broad check (a source guard test, an invariant in `supabase/invariants/`, a pipeline assertion) over many narrow tests, and keep CI time low.
- Look for the same mistake elsewhere in the code, and fix or list what you find.

**Bug loops (this fix brings back that bug):**
- Every bug fix keeps a permanent test, named after its bug or issue. Nobody deletes or loosens such a test to get another fix through. CI warns when a PR deletes a test file or skips a test, and asks for the reason in the PR.
- If a fix makes an earlier bug's test fail, that's a loop. Stop patching after the first time round, and link the two issues.
- Meanwhile, leave the less harmful of the two bugs live (use the scale above).
- Find the shared cause, usually one rule held in two places, and put in one fix that passes both tests together.
- If both can't be right, it's a product choice: send it to the coordinator in plain words for the owner to decide.

## Pipeline rules

- **Run `pnpm check:push` before every push.** It runs, for what the branch changes, the CI checks that most often failed on PRs (unit tests, lint, types, verify:env, actionlint, migration order and safety, the checks above, the app map, the Edge Function limit) in about two minutes. Fix what it reports, then push once.
- **Every action on every screen people look for it** (record a payment, ask for one, receipt, refund, email, call or WhatsApp, open the client). `check:push` and the PR's run page list what a changed screen lacks and the screens that have it. It only warns. Put each missing action on the drawing the owner approves, or, when it is left out on purpose, add it to `ON_PURPOSE` in `scripts/ci/screen-actions.mjs` with why. `node scripts/ci/screen-actions.mjs` lists the whole app.
- **Edge Functions are capped at 99 per project.** Supabase documents 100 on the Free plan, but it refused a deploy at exactly 100. The limit is kept in `scripts/ci/edge-function-limit.mjs`, and PR CI fails at 100. Add a function only when there is a free place, or fold it into an existing one.
- **Never set a shared secret by hand in one place.** A secret with copies in more than one place (Supabase, Cloudflare workers/Pages, GitHub, the DB) changes only through its pipeline rotation, which sets and verifies every copy. List and rotations: `docs/deployment/SHARED-SECRETS.md`.
- **A check that stops you is right until shown otherwise.** Fix what it found. Where the case is meant, say why beside it (`// ok(rule): why`, `-- safe: why`). Never switch a check off, loosen it or skip it to get a change through.
