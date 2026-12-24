#!/usr/bin/env bash
# Are the committed generated files the same as a fresh build?
# One check for CI (local-stack job) and `pnpm check:push`, so the two can't disagree.
#
#   bash scripts/ci/generated-fresh.sh "<how to fix>" <path>...
#
# Run it right after the generator. It compares the given paths with what is
# committed (new, untracked files count too), prints the difference, writes it
# to db-types.patch for CI to attach, and fails with the fix command.
# `PostgrestVersion` follows whichever PostgREST generated the types (hosted
# vs local CLI), so that one line is not compared.
set -euo pipefail
fix="$1"
shift
# intent-to-add, so newly generated (untracked) files show in the diff too
git add -N -- "$@"
if ! git diff --exit-code --stat -I 'PostgrestVersion' -- "$@"; then
  git diff -I 'PostgrestVersion' -- "$@" | head -300 || true
  git diff --binary -- "$@" > db-types.patch
  echo "::error::Generated files are stale. Fix: ${fix}"
  exit 1
fi
