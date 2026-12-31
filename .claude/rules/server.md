---
paths:
  - "supabase/functions/**"
  - "workers/**"
  - "packages/shared/**"
---

# Server code

**Who is asking**

- Every function first finds out who is asking, their studio and their role, from the sign-in and never from what was sent. A public one has a reason in `edge-verify-jwt-reasons.test.ts`.
- The service key passes every row rule. So each read and save with it names the studio: `.eq("tenant_id", tenantId)`.
- Something that isn't theirs answers "not found", the same as something that doesn't exist.
- A public form has a limit on how often (`_shared/rate-limit.ts`) and Turnstile where people type.

**What comes in and goes out**

- Check the body with a zod schema and refuse the rest with a 400.
- An error to a person is short and plain and says what to do next. The details go to the log, without names, emails, phones or health notes.
- A file link is short-lived and made only after the check of who is asking.

**Calls to others**

- `fetch(url, { signal: AbortSignal.timeout(ms) })`: 5 to 20 seconds. Say what happens when it runs out.
- Reads may be tried again, waiting longer each time. A charge, a document or a message whose result is unknown is never sent again: keep it pending and ask the provider.

**Money**

- Worked out by fixed rules in `packages/shared`, never by AI. A person decides a refund, and `created_by` or `approved_by` and `audit_log` keep who.
- A read that fails is not a zero, an empty list or "no discount". Stop, charge nothing, tell nobody it failed on their side, and try again later.
- A payment notice is believed only after its signature or secret is checked, or the provider is asked. The amount, the studio and the payment must be the ones we started. The same notice twice changes nothing.
- The studio's invoicing service makes tax documents and their numbers. Keep no second numbering, and write no tax rates into code. The one tax limit in code is the yearly osek patur limit (owner yes, 31 Dec 2026): `packages/shared/src/osekPatur.ts`, a line for each year, copied only from the Tax Authority's page named there, with the day it was read. Until a new year's number is published, the last one is used and the screen says so.

**AI**

- Send no names, contact details or health notes to a model: an id or a summary. A person confirms anything AI suggests about a person.

**Runs on a schedule** do each studio and each row on its own: one that fails is reported and never stops the rest.
