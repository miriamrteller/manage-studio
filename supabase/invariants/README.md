# Data invariants

Things that must always be true in the data, whichever code path wrote it. Each `.sql`
file here is one invariant: a single `SELECT` that returns **one number**, the count of
rows that break it (0 = fine). Never return names, emails or other personal data: the
count goes into a public GitHub issue.

`scripts/ci/data-invariants.mjs` runs every file in a READ ONLY transaction on dev and
prod each night (db-health.yml). Any count above 0 opens or updates the `db-drift` issue.

Add one when a bug fix is about the state of the data (prevention rule in CLAUDE.md):
it then catches the same bad state from any other code path, not only the one fixed.
Start the file with a `--` comment saying what must be true and which fix it came from.
