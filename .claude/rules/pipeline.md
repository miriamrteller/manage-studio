---
paths:
  - ".github/**"
  - "scripts/**"
  - "**/package.json"
  - "pnpm-lock.yaml"
  - "docs/deployment/**"
---

# Pipeline, packages and secrets

- `docs/deployment/DEV-PROD-PIPELINE.md` is how a change goes live. Everything reaches `main` through a pull request with every check green.
- **Actions** from others are named by their full commit, with the version beside it: `uses: owner/action@<40 letters> # v4`. A version name can be moved to other code; a commit can't. [check: `scripts/ci/pinned-actions.mjs`]
- A workflow asks for the fewest `permissions` it needs, and text from a pull request goes in through `env:`, never straight into a script.
- **A new package** needs the owner's yes, a reason what we have won't do, a known maker and a version that still gets fixes. `scripts/ci/code/new-weak-packages.mjs` stops one with a known high or critical weakness.
- **Weaknesses in what we already use** are fixed within 2 days when critical, 7 when high and 30 otherwise, counted from GitHub's alert. When one can't reach us, say why on the alert and look again when it changes. Never describe an open one in this public repo.
- **Secrets** never go in code, logs or a `VITE_` name. One in more than one place changes only through its rotation: `docs/deployment/SHARED-SECRETS.md`. One that got out is replaced the same day, not only deleted.
- **A new check** has its own test, takes seconds, compares a change with `main` so old cases don't stop new work, and says how to put it right.
- **After a release,** look at the live site for what changed, with an example studio. If it is worse than before, go back first and find out why after.
