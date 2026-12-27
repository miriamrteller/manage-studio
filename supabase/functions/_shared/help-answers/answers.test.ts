import { assert, assertEquals, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { acceptHelpAnswer, helpAnswerEmail, helpAnswerSchema, sendHelpAnswer } from "./answers.ts";
import { HELP_ANSWER_SENDING } from "../email-dist/feedback.js";

type Row = Record<string, unknown>;
function fakeService(rows: Row[], calls: string[]) {
  return {
    from(table: string) {
      calls.push(table);
      const filters: Array<(r: Row) => boolean> = [];
      let patch: Row | null = null;
      const run = () => {
        const hit = rows.filter((r) => filters.every((f) => f(r)));
        if (patch) hit.forEach((r) => Object.assign(r, patch));
        return { data: hit.map((r) => ({ ...r })), error: null };
      };
      const q = {
        select: () => q,
        update: (p: Row) => ((patch = p), q),
        eq: (k: string, v: unknown) => (filters.push((r) => r[k] === v), q),
        is: (k: string, v: unknown) => (filters.push((r) => (r[k] ?? null) === v), q),
        limit: () => q,
        maybeSingle: () => Promise.resolve({ data: run().data[0] ?? null, error: null }),
        then: (ok: (v: unknown) => unknown) => Promise.resolve(run()).then(ok),
      };
      return q;
    },
  };
}

Deno.test("help answers: sending is on (owner's yes, 27 Dec 2026), and switched off it is refused", async () => {
  assertEquals(HELP_ANSWER_SENDING, true);
  const calls: string[] = [];
  const id = crypto.randomUUID();
  const service = fakeService([{ id, kind: "help", status: "new", help_answer: "Yes." }], calls);
  assertEquals(await sendHelpAnswer(service, id, new Date(), false), "off");
  assertEquals(calls, []);
});

Deno.test("help answers: stored only on a help question that is still open", async () => {
  const open = { id: crypto.randomUUID(), kind: "help", status: "new" };
  const closed = { id: crypto.randomUUID(), kind: "help", status: "done" };
  const idea = { id: crypto.randomUUID(), kind: "idea", status: "new" };
  const rows: Row[] = [open, closed, idea];
  const service = fakeService(rows, []);
  const body = (id: string) => helpAnswerSchema.parse({ id, answer: "Press Edit email text.", fixed_note: "new guide" });
  assertEquals(await acceptHelpAnswer(service, body(open.id)), "stored");
  assertEquals(rows[0].help_answer, "Press Edit email text.");
  assertEquals(rows[0].help_fixed_note, "new guide");
  assertEquals(await acceptHelpAnswer(service, body(closed.id)), "not_open");
  assertEquals(await acceptHelpAnswer(service, body(idea.id)), "not_open");
});

Deno.test("help answers: the email is as drawn, without the filing label, in the admin's language", () => {
  const en = helpAnswerEmail({
    language: "en",
    name: "Dana",
    question: "[Ask OpalSwift: no guide yet] How do I edit the wording of the email?",
    answer: "Press Edit email text where you send the email.",
    learned: true,
  });
  assertEquals(en.subject, "The answer to your question");
  for (const s of ["Hello Dana,", "Thanks for asking. Here&#39;s the answer:", "&quot;How do I edit the wording of the email?&quot;", "next time you&#39;ll get the answer"]) {
    assertStringIncludes(en.html, s);
  }
  assert(!en.html.includes("[Ask OpalSwift"));
  const he = helpAnswerEmail({ language: "he", name: null, question: "?", answer: "כן.", learned: false });
  assertStringIncludes(he.html, 'dir="rtl"');
  assertEquals(he.subject, "התשובה לשאלה שלך");
});

Deno.test("help answers: with sending on, the answer goes once and closes the question", async () => {
  const id = crypto.randomUUID();
  const tenant = crypto.randomUUID();
  const profile = crypto.randomUUID();
  const rows: Row[] = [
    { id, tenant_id: tenant, kind: "help", status: "new", sent_by: profile, message: "Q?", help_answer: "A.", help_fixed_note: null },
    { id: profile, email: "admin@studio.test", language: "en" },
  ];
  const sent: string[] = [];
  const realFetch = globalThis.fetch;
  for (const [k, v] of Object.entries({ NOTIFICATION_FROM_EMAIL: "OpalSwift <no-reply@opalswift.test>", CLOUDFLARE_ACCOUNT_ID: "a", CLOUDFLARE_EMAIL_API_TOKEN: "t" })) Deno.env.set(k, v);
  globalThis.fetch = (_u: string | URL | Request, init?: RequestInit) => {
    sent.push(JSON.parse(String(init?.body)).subject);
    return Promise.resolve(new Response(JSON.stringify({ success: true, result: {} }), { status: 200 }));
  };
  try {
    const service = fakeService(rows, []);
    assertEquals(await sendHelpAnswer(service, id, new Date(), true), "sent");
    assertEquals(rows[0].status, "done");
    assert(rows[0].help_sent_at);
    assertEquals(await sendHelpAnswer(service, id, new Date(), true), "not_open");
    assertEquals(sent, ["The answer to your question"]);
  } finally {
    globalThis.fetch = realFetch;
  }
});
