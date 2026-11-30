/**
 * A repeat enquiry from the same email updates the lead, never repeats it.
 * Run: cd supabase/functions && deno test crm-lead-capture/repeat-lead.test.ts
 * All names and addresses are made up.
 */
import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import {
  bringsSomethingNew,
  escapeLike,
  repeatEnquiryUpdate,
  shouldAlertStudio,
  writeInboundLead,
  type LeadTenant,
} from "../_shared/crm-contract/lead-ingest-core.ts";

const answer = (value: string) => ({ label: { en: "Q" }, value, display: [{ en: value }] });

const existing = {
  id: "lead-1",
  stage: "contacted",
  answers: { c_grade: answer("2"), c_cls: answer("0") },
  name: "Dana Parent",
  phone: "+972500000000",
  interest: "Grades 1-2",
  last_communication_note: "First message",
  language: "en",
  child_name: "Noa",
  child_birth_date: null,
  event_date: null,
  offering_id: "class-1",
};

const blankFields = { name: "Dana Parent", email: "dana@family.test", phone: null, interest: null, lastCommunicationNote: null };

Deno.test("newer values replace older ones; blanks never wipe", () => {
  const update = repeatEnquiryUpdate(existing, { ...blankFields, phone: "+972511111111" }, {
    receivedAt: "2026-12-01T10:00:00Z",
    form: { columns: { offering_id: "class-2", child_name: "" }, answers: { c_cls: answer("1"), c_trial: answer("0") } },
    language: null,
  });
  assertEquals(update.phone, "+972511111111");
  assertEquals(update.offering_id, "class-2");
  assert(!("child_name" in update), "a blank child name keeps the old one");
  assert(!("last_communication_note" in update), "no message keeps the old one");
  assert(!("interest" in update));
  assertEquals(update.answers, { c_grade: answer("2"), c_cls: answer("1"), c_trial: answer("0") });
  assert(!("stage" in update), "a contacted lead keeps its stage");
});

Deno.test("a lost lead that writes again is new again; an enrolled one stays enrolled", () => {
  const opts = { receivedAt: "2026-12-01T10:00:00Z", form: null, language: null };
  assertEquals(repeatEnquiryUpdate({ ...existing, stage: "lost" }, blankFields, opts).stage, "new");
  assert(!("stage" in repeatEnquiryUpdate({ ...existing, stage: "won" }, blankFields, opts)));
});

Deno.test("the same form sent again brings nothing new; a new message or answer does", () => {
  const opts = { receivedAt: "2026-12-01T10:00:00Z", language: "he" as const };
  const same = repeatEnquiryUpdate(existing, blankFields, {
    ...opts,
    form: { columns: { offering_id: "class-1" }, answers: { c_cls: answer("0") } },
  });
  assert(!bringsSomethingNew(existing, same));
  assert(bringsSomethingNew(existing, repeatEnquiryUpdate(existing, { ...blankFields, lastCommunicationNote: "A question" }, { ...opts, form: null })));
  assert(bringsSomethingNew(existing, repeatEnquiryUpdate(existing, blankFields, { ...opts, form: { columns: {}, answers: { c_cls: answer("2") } } })));
});

Deno.test("alerts: new lead yes, repeat only with something new, duplicate never", () => {
  assert(shouldAlertStudio({ outcome: "created", leadId: "a" }));
  assert(shouldAlertStudio({ outcome: "updated", leadId: "a", changed: true }));
  assert(!shouldAlertStudio({ outcome: "updated", leadId: "a", changed: false }));
  assert(!shouldAlertStudio({ outcome: "duplicate", leadId: "a" }));
});

Deno.test("LIKE wildcards in an address are matched literally", () => {
  assertEquals(escapeLike("a_b%c\\d@x.test"), "a\\_b\\%c\\\\d@x.test");
});

/** A fake service client recording calls; `leads` select answers with `found`. */
function fakeService(found: unknown) {
  const calls: Array<{ op: string; args: unknown[] }> = [];
  return {
    calls,
    from(_table: string) {
      const q: Record<string, unknown> = {};
      for (const m of ["select", "eq", "ilike", "order", "limit", "not", "is"]) {
        q[m] = (...args: unknown[]) => (calls.push({ op: m, args }), q);
      }
      q.update = (row: unknown) => (calls.push({ op: "update", args: [row] }), q);
      q.insert = (row: unknown) => (calls.push({ op: "insert", args: [row] }), q);
      q.maybeSingle = () => Promise.resolve({ data: found, error: null });
      q.single = () => Promise.resolve({ data: { id: "new-lead" }, error: null });
      q.then = (ok: (v: unknown) => unknown) => Promise.resolve({ error: null }).then(ok);
      return q;
    },
  };
}

const tenant = { id: "t1" } as LeadTenant;
const opts = { channel: "website" as const, sourceRef: null, receivedAt: "2026-12-01T10:00:00Z" };

Deno.test("same email in other capitals updates the existing lead at any stage", async () => {
  const service = fakeService({ ...existing, stage: "won" });
  const result = await writeInboundLead(service, tenant, { ...blankFields, email: "DANA@Family.test" }, opts);
  assertEquals(result.outcome, "updated");
  assertEquals(result.leadId, "lead-1");
  assertEquals(result.changed, false);
  assert(service.calls.some((c) => c.op === "ilike" && c.args[1] === "DANA@Family.test"));
  assert(!service.calls.some((c) => c.op === "insert"));
  assert(!service.calls.some((c) => c.op === "not"), "no stage filter: an email is never repeated");
});

Deno.test("a new email makes a new lead", async () => {
  const service = fakeService(null);
  const result = await writeInboundLead(service, tenant, blankFields, opts);
  assertEquals(result.outcome, "created");
  assert(service.calls.some((c) => c.op === "insert"));
});
