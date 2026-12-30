---
paths:
  - "supabase/migrations/**"
  - "supabase/tests/**"
  - "supabase/prod-tasks/**"
  - "supabase/seed*.sql"
---

# Database

**A migration runs while people use the app, and before the new app is out.** `scripts/ci/migration-safety.mjs` checks the first four.

- Start every migration with `SET lock_timeout = '10s';`. A change that waits for a busy table holds up everyone behind it; the release tries again by itself.
- Never drop or rename a table, column or function that the live app uses, change a column's type, or make a column "must be filled in", in one step. Add the new, move the code over, take the old away in a later release.
- Never change or delete what people saved. A release changes code only.
- Safe for a reason? Say it right above the statement: `-- safe: nothing reads it since #123`.
- Files on `main` are never edited, renamed or deleted: put a mistake right with a new file. Say at the top what it does and, when it isn't obvious, how to undo it.
- On a big table (payments, people, engagements, logs), don't add an index or a rule that reads every row while people wait: add the rule as `NOT VALID` and validate it later.

**Every table**

- Has `tenant_id`, row security, and rules for the studio's admin, its clients and nobody else. `supabase/tests/studio-separation` tests it the day it is added; a table that belongs to no studio is listed there with why.
- The same for a file store (bucket): the studio's id is the first folder.
- In a rule, write `(SELECT auth.uid())`, so it runs once and not for every row.
- Has an index on every link to another table that is searched by.
- Keeps "once" with a unique rule (`UNIQUE`), not by looking first and saving after.

**Functions**

- `SECURITY DEFINER` only when needed, with `SET search_path = public`, and a check at the top of who is asking and for which studio. List who may run it in `supabase/security/definer-execute.json`.
- What must happen together happens in one function, so half of it is never saved.

**Tests** run on throwaway databases: copy a folder in `supabase/tests`. Never open a studio's records in the live database.
