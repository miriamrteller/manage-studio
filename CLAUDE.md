# CLAUDE.md

OpalSwift (manage-studio): React app in `apps/web`, Supabase in `supabase/`, shared code in `packages/shared`.

## Product rules (owner)

- **Prefill everything we can.** Any field whose value OpalSwift already knows (from the studio, the person, a previous signed form, the class, the season, etc.) must be prefilled and editable, never asked blank. Fully inferable settings are hidden behind "Details we filled in for you".
- **Never block the flow.** Warnings, reminders and notices are informational and dismissible. Don't add required ticks or extra steps unless the owner asked for that specific step.
- **No images of people, anywhere:** icons, illustrations, avatars, demo data, marketing.
- **Everything legal goes on the lawyer list.** Any change to legal wording (`docs/legal`, templates, consent/waiver text, DPA, privacy, terms) is marked `[[LAWYER: confirm]]` and added to `docs/legal/AWAITING-LAWYER-REVIEW.md`.
- **Only one current copy of any document.** Generated outputs (e.g. the lawyer pack) replace old versions, and superseded copies are deleted (git keeps history).

## New features (owner, 16 Dec 2026)

- **Breaking changes are flagged at planning.** Every feature plan (and the UI/flow shown to the owner for a yes) answers: "Will this change something studios already rely on (a flow, a price, a page they use, a setting)?" If yes, say so at the top of the plan as a warning, with what studios must do. That entry gets `needsAction: true` in the release list.
- **Every new feature studios will notice goes on the release list**: an entry in `packages/shared/src/releases.ts` with the day it goes live, and short notes in EN and HE (`whats_new.items.<id>`). Show the feature only when `useIsReleased()('<id>')` is true, so studios with "Get new features early" off get it on the 1st of the next month. Fixes are not listed and never wait.

## Code rules

- **Single source of truth.** Every value is stored once and every rule (prices, amounts, formatting) is written once, in `packages/shared`, and used from there. See `docs/architecture/SINGLE-SOURCE-OF-TRUTH.md`; `single-source-of-truth.test.ts` guards it.

## Pipeline rules

- **Run `pnpm check:push` before every push.** It runs, for what the branch changes, the CI checks that most often failed on PRs (unit tests, lint, types, verify:env, actionlint, migration order, the app map, the Edge Function limit) in about two minutes. Fix what it reports, then push once.
- **Edge Functions are capped at 100 per project** (Supabase Free plan; limit kept in `scripts/ci/edge-function-limit.mjs`). PR CI fails over the limit. Add a function only when there is a free place, or fold it into an existing one.
- **Never set a shared secret by hand in one place.** A secret with copies in more than one place (Supabase, Cloudflare workers/Pages, GitHub, the DB) changes only through its pipeline rotation, which sets and verifies every copy. List and rotations: `docs/deployment/SHARED-SECRETS.md`.
