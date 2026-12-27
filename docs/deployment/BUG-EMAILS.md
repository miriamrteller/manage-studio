# Bug emails to studios

Owner, 24 and 27 Dec 2026: "transparent emails to the admin if there's a bug, and when it is fixed".
Rules and the fixed list: `packages/shared/src/bugNotices.ts`. Code: `supabase/functions/_shared/bugs/notices.ts`.

## When a bug is confirmed

For each studio that reported it, or whose clients, money, data or pages were affected (not for
small things nobody noticed), the run that confirmed it posts one notice to `idea-plan` with the
planner key (`x-idea-plan-key`):

```json
{ "bug_notice": {
  "tenant_id": "<studio>", "issue": 1234, "feedback_id": "<the studio's own bug report, if any>",
  "text": {
    "en": { "topic": "pay links", "what_wrong": "...", "affects": "...", "meanwhile": "...", "works_now": "...", "todo": "" },
    "he": { "topic": "קישורי תשלום", "what_wrong": "...", "affects": "...", "meanwhile": "...", "works_now": "...", "todo": "" }
  }
} }
```

- Write it for that studio only: its own numbers, never another studio's name or details.
- `todo` is empty when the studio need do nothing ("No, nothing." is shown).
- The "we found it, we're fixing it" email goes at once. A second notice for the same studio and
  issue is refused (409): one pair per problem per studio.
- Ids go only in the request, never in the repo, a commit or a PR (public repo).

## When it is fixed

The fix PR adds its issue number to `FIXED_BUGS` in `packages/shared/src/bugNotices.ts`. When that
release is live, the hourly `run-idea-steps` notes it, and an hour later sends "Fixed". If the fix
was live before the first email went, the studio gets one "found and fixed" email instead. A
rolled-back release takes the number away again, so nothing is sent.

Platform > Feedback shows on each bug what its studio was emailed, and when.

The calls need a session whose network allows the prod Supabase project, the same as the
idea planning run.
