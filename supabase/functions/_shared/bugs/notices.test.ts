import { assert, assertEquals, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { acceptBugNotice, bugEmail, bugNoticeSchema, type BugNoticeRow, runBugNotices } from "./notices.ts";
import { nextBugEmail } from "../email-dist/bugNotices.js";

const text = {
  en: {
    topic: "pay links",
    what_wrong: "pay links emailed from Owed to you didn't reach some parents.",
    affects: "3 pay links sent on 22 Dec. Your payments and records are safe.",
    meanwhile: "open the person's page, copy the pay link and send it on WhatsApp.",
    works_now: "pay links from Owed to you reach parents again.",
    todo: "Please send these 3 pay links again.",
  },
  he: {
    topic: "קישורי תשלום",
    what_wrong: "קישורי תשלום שנשלחו מ'חייבים לך' לא הגיעו לחלק מההורים.",
    affects: "3 קישורי תשלום שנשלחו ב-22 בדצמבר. התשלומים והרשומות שלך בטוחים.",
    meanwhile: "פותחים את הדף של האדם, מעתיקים את קישור התשלום ושולחים בוואטסאפ.",
    works_now: "קישורי תשלום מ'חייבים לך' מגיעים שוב להורים.",
    todo: "",
  },
};

Deno.test("bug emails: the confirmed email says what went wrong, what it affects and what to do meanwhile", () => {
  const e = bugEmail("confirmed", { language: "en", name: "Dana", text });
  assertEquals(e.subject, "We found a problem with pay links, and we're fixing it");
  for (const s of ["Hello Dana,", "What went wrong:", "What it affects:", "Meanwhile:", "as soon as the fix is live"]) assertStringIncludes(e.html, s);
  assertStringIncludes(e.html, "didn&#39;t reach some parents");
});

Deno.test("bug emails: Hebrew admins get Hebrew, right to left, with 'nothing to do' when there is nothing", () => {
  const e = bugEmail("fixed", { language: "he", name: null, text });
  assertEquals(e.subject, "תוקן: קישורי תשלום");
  assertStringIncludes(e.html, 'dir="rtl"');
  assertStringIncludes(e.html, "שלום,");
  assertStringIncludes(e.html, "לא, שום דבר.");
});

Deno.test("bug emails: found and fixed is one email with all four parts", () => {
  const e = bugEmail("found_and_fixed", { language: "en", name: "Dana", text });
  for (const s of ["What went wrong:", "What it affects:", "What works now:", "Do you need to do anything?", "send these 3 pay links again"]) {
    assertStringIncludes(e.html, s);
  }
  assert(!e.html.includes("Meanwhile:"));
});

Deno.test("bug emails: one pair per problem, 'fixed' only once the fix has been live an hour", () => {
  const now = new Date("2026-12-28T12:00:00Z");
  const fresh = { confirmed_sent_at: null, fixed_sent_at: null };
  const told = { confirmed_sent_at: "2026-12-28T08:00:00Z", fixed_sent_at: null };
  assertEquals(nextBugEmail(fresh, null, now), "confirmed");
  assertEquals(nextBugEmail(fresh, "2026-12-28T11:30:00Z", now), null);
  assertEquals(nextBugEmail(fresh, "2026-12-28T10:59:00Z", now), "found_and_fixed");
  assertEquals(nextBugEmail(told, null, now), null);
  assertEquals(nextBugEmail(told, "2026-12-28T11:30:00Z", now), null);
  assertEquals(nextBugEmail(told, "2026-12-28T11:00:00Z", now), "fixed");
  assertEquals(nextBugEmail({ ...told, fixed_sent_at: "2026-12-28T11:00:00Z" }, "2026-12-28T09:00:00Z", now), null);
});

Deno.test("bug emails: the notice must carry English and Hebrew text", () => {
  assert(bugNoticeSchema.safeParse({ tenant_id: crypto.randomUUID(), issue: 12, text }).success);
  assert(!bugNoticeSchema.safeParse({ tenant_id: crypto.randomUUID(), issue: 12, text: { en: text.en } }).success);
});

// --- The flow, against an in-memory service client -------------------------------------------

type Row = Record<string, unknown>;
function fakeService(tables: Record<string, Row[]>) {
  return {
    from(table: string) {
      const rows = (tables[table] ??= []);
      const filters: Array<(r: Row) => boolean> = [];
      let patch: Row | null = null;
      let inserted: Row | null = null;
      let limit = Infinity;
      const run = () => {
        if (inserted) {
          if (table === "platform_bug_notices" && rows.some((r) => r.tenant_id === inserted!.tenant_id && r.issue === inserted!.issue)) {
            return { data: null, error: { code: "23505", message: "duplicate" } };
          }
          const row = { id: crypto.randomUUID(), confirmed_sent_at: null, fix_seen_at: null, fixed_sent_at: null, ...inserted };
          rows.push(row);
          return { data: [row], error: null };
        }
        const hit = rows.filter((r) => filters.every((f) => f(r))).slice(0, limit);
        if (patch) hit.forEach((r) => Object.assign(r, patch));
        return { data: hit.map((r) => ({ ...r })), error: null };
      };
      const q = {
        select: () => q,
        insert: (r: Row) => ((inserted = r), q),
        update: (p: Row) => ((patch = p), q),
        eq: (k: string, v: unknown) => (filters.push((r) => r[k] === v), q),
        is: (k: string, v: unknown) => (filters.push((r) => (r[k] ?? null) === v), q),
        in: (k: string, v: unknown[]) => (filters.push((r) => v.includes(r[k])), q),
        not: (k: string, _op: string, _v: unknown) => (filters.push((r) => r[k] != null), q),
        contains: (k: string, v: unknown[]) => (filters.push((r) => v.every((x) => (r[k] as unknown[] | undefined)?.includes(x))), q),
        limit: (n: number) => ((limit = n), q),
        single: () => Promise.resolve((({ data, error }) => ({ data: data?.[0] ?? null, error }))(run())),
        maybeSingle: () => Promise.resolve((({ data, error }) => ({ data: data?.[0] ?? null, error }))(run())),
        then: (ok: (v: unknown) => unknown, bad?: (e: unknown) => unknown) => Promise.resolve(run()).then(ok, bad),
      };
      return q;
    },
  };
}

function studio(early = true) {
  const tenant = crypto.randomUUID();
  const profile = crypto.randomUUID();
  const feedback = crypto.randomUUID();
  const tables: Record<string, Row[]> = {
    tenants: [{ id: tenant, early_features: early, subdomain: "somestudio" }],
    user_profiles: [{ id: profile, tenant_id: tenant, email: "admin@studio.test", language: "en", role: ["tenant_admin"], is_platform_support: false }],
    people: [{ tenant_id: tenant, user_profile_id: profile, name: "Dana Levi" }],
    studio_feedback: [{ id: feedback, tenant_id: tenant, kind: "bug", status: "new" }],
    platform_bug_notices: [],
  };
  return { tenant, feedback, tables, service: fakeService(tables) };
}

async function withMail(fn: (sent: Array<{ subject: string; to: unknown }>) => Promise<void>) {
  const sent: Array<{ subject: string; to: unknown }> = [];
  const realFetch = globalThis.fetch;
  for (const [k, v] of Object.entries({ NOTIFICATION_FROM_EMAIL: "OpalSwift <no-reply@opalswift.test>", CLOUDFLARE_ACCOUNT_ID: "a", CLOUDFLARE_EMAIL_API_TOKEN: "t" })) Deno.env.set(k, v);
  globalThis.fetch = (_u: string | URL | Request, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body));
    sent.push({ subject: body.subject, to: body.to });
    return Promise.resolve(new Response(JSON.stringify({ success: true, result: {} }), { status: 200 }));
  };
  try {
    await fn(sent);
  } finally {
    globalThis.fetch = realFetch;
  }
}

Deno.test("bug emails: found, then fixed an hour after the fix is live, never a third, and the report moves along", async () => {
  await withMail(async (sent) => {
    const s = studio();
    const t0 = new Date("2026-12-28T08:00:00Z");
    assertEquals(await acceptBugNotice(s.service, { tenant_id: s.tenant, issue: 4242, feedback_id: s.feedback, text }, t0), "sent");
    assertEquals(sent.length, 1);
    assertEquals(sent[0].subject, "We found a problem with pay links, and we're fixing it");
    assertEquals(s.tables.studio_feedback[0].status, "planned");

    // The same problem again for this studio: no second pair.
    assertEquals(await acceptBugNotice(s.service, { tenant_id: s.tenant, issue: 4242, text }, t0), "exists");

    // Not fixed yet: nothing.
    await runBugNotices(s.service, new Date("2026-12-28T09:00:00Z"), []);
    // The fix is live: noted, but not an hour yet.
    await runBugNotices(s.service, new Date("2026-12-28T10:00:00Z"), [4242]);
    assertEquals(sent.length, 1);
    await runBugNotices(s.service, new Date("2026-12-28T11:00:00Z"), [4242]);
    assertEquals(sent.length, 2);
    assertEquals(sent[1].subject, "Fixed: pay links");
    assertEquals(s.tables.studio_feedback[0].status, "done");
    await runBugNotices(s.service, new Date("2026-12-28T12:00:00Z"), [4242]);
    assertEquals(sent.length, 2);
  });
});

Deno.test("bug emails: a rolled-back fix is not reported fixed", async () => {
  await withMail(async (sent) => {
    const s = studio();
    await acceptBugNotice(s.service, { tenant_id: s.tenant, issue: 7, text }, new Date("2026-12-28T08:00:00Z"));
    await runBugNotices(s.service, new Date("2026-12-28T09:00:00Z"), [7]);
    await runBugNotices(s.service, new Date("2026-12-28T09:30:00Z"), []);
    await runBugNotices(s.service, new Date("2026-12-28T10:30:00Z"), [7]);
    assertEquals(sent.length, 1);
    await runBugNotices(s.service, new Date("2026-12-28T11:30:00Z"), [7]);
    assertEquals(sent.map((m) => m.subject), ["We found a problem with pay links, and we're fixing it", "Fixed: pay links"]);
  });
});

Deno.test("bug emails: fixed before the first email went means one 'found and fixed' email", async () => {
  await withMail(async (sent) => {
    const s = studio(false); // not early: the emails reach it on the 1st of the month
    await acceptBugNotice(s.service, { tenant_id: s.tenant, issue: 9, text }, new Date("2026-12-28T08:00:00Z"));
    assertEquals(sent.length, 0);
    await runBugNotices(s.service, new Date("2026-12-30T08:00:00Z"), [9]);
    await runBugNotices(s.service, new Date("2027-01-01T08:00:00Z"), [9]);
    assertEquals(sent.map((m) => m.subject), ["We found and fixed a problem with pay links"]);
    await runBugNotices(s.service, new Date("2027-01-01T09:00:00Z"), [9]);
    assertEquals(sent.length, 1);
    const row = s.tables.platform_bug_notices[0] as unknown as BugNoticeRow;
    assert(row.confirmed_sent_at && row.fixed_sent_at);
  });
});
