import { assertEquals } from "jsr:@std/assert@1";
import { deletionEmail, deletionNextStep, runStudioDeletion, type DueRow, type FilesRow } from "./studio-deletion.ts";

const DAY = 86_400_000;
const stopped = Date.parse("2027-01-01T00:00:00Z");
const at = (days: number) => new Date(stopped + days * DAY);

function row(over: Partial<DueRow> = {}): DueRow {
  return {
    tenant_id: "t1", name: "Studio", language: "en", stopped_at: new Date(stopped).toISOString(), reason: "trial",
    paid_before: false, hold: null, switched_on: true, files: [],
    steps: { tenant_id: "t1", stopped_at: new Date(stopped).toISOString(), sent: {}, closed_at: null, held: null, held_told_at: null },
    ...over,
  };
}
const files = (kind: "warning" | "closing"): FilesRow => ({
  id: kind, kind, stopped_at: new Date(stopped).toISOString(), zip_path: "x", zip_bytes: 10,
  link_ends_at: at(120).toISOString(), copy_checked: true, sent_at: null, delivered: null,
});

Deno.test("nothing happens while switched off, while paying, or while held", () => {
  assertEquals(deletionNextStep(row({ switched_on: false }), at(100)).do, "none");
  assertEquals(deletionNextStep(row({ stopped_at: null, reason: null, steps: null }), at(100)).do, "none");
  assertEquals(deletionNextStep(row({ stopped_at: null, reason: null }), at(100)).do, "reset");
  for (const hold of ["running_plan", "kept", "took_money", "hq", "set_up_by_opalswift", "existing", "copy_not_opened"]) {
    assertEquals(deletionNextStep(row({ hold }), at(100)).do, "none", hold);
  }
});

Deno.test("the steps go in order, on their days: 60, 81 (files asked), 83, 89, 90, then 48 hours after email 4", () => {
  const r = row();
  assertEquals(deletionNextStep(r, at(59)).do, "none");
  assertEquals(deletionNextStep(r, at(60)), { do: "send", email: "email1" });
  r.steps!.sent.email1 = { at: at(60).toISOString(), delivered: true };
  assertEquals(deletionNextStep(r, at(80)).do, "none");
  assertEquals(deletionNextStep(r, at(81)).do, "want_files");
  r.steps!.sent.files_wanted = { kind: "warning", link_ends_at: at(120).toISOString() };
  assertEquals(deletionNextStep(r, at(83)).do, "none", "no files yet: wait");
  r.files = [files("warning")];
  assertEquals(deletionNextStep(r, at(83)), { do: "send_files", email: "email2", files: files("warning") });
  r.steps!.sent.email2 = { at: at(83).toISOString(), delivered: true };
  assertEquals(deletionNextStep(r, at(89)), { do: "send", email: "email3" });
  r.steps!.sent.email3 = { at: at(89).toISOString(), delivered: true };
  assertEquals(deletionNextStep(r, at(89.9)).do, "none");
  assertEquals(deletionNextStep(r, at(90)).do, "close");
  r.steps!.closed_at = at(90).toISOString();
  assertEquals(deletionNextStep(r, at(90)).do, "want_files");
  r.steps!.sent.files_wanted = { kind: "closing", link_ends_at: at(120).toISOString() };
  assertEquals(deletionNextStep(r, at(90)).do, "none");
  r.files = [files("warning"), files("closing")];
  assertEquals(deletionNextStep(r, at(91)).do, "send_files");
  r.steps!.sent.email4 = { at: at(91).toISOString(), delivered: true };
  assertEquals(deletionNextStep(r, at(92.9)).do, "none", "within 48 hours: paying still opens it");
  assertEquals(deletionNextStep(r, at(93)).do, "purge");
});

Deno.test("a declined card after paying gets 120 days; never paid gets 90", () => {
  assertEquals(deletionNextStep(row({ reason: "unpaid", paid_before: true }), at(60)).do, "none");
  assertEquals(deletionNextStep(row({ reason: "unpaid", paid_before: true }), at(90)), { do: "send", email: "email1" });
  assertEquals(deletionNextStep(row({ reason: "unpaid", paid_before: false }), at(60)), { do: "send", email: "email1" });
  assertEquals(deletionNextStep(row({ reason: "cancelled", paid_before: true }), at(60)), { do: "send", email: "email1" });
});

Deno.test("never closed without the files delivered: a bounce or no files holds the studio", () => {
  const bounced = row();
  bounced.steps!.sent = { files_wanted: { kind: "warning", link_ends_at: "" }, email2: { at: at(83).toISOString(), delivered: false } };
  assertEquals(deletionNextStep(bounced, at(84)).do, "hold");
  assertEquals(deletionNextStep(bounced, at(95)).do, "hold");
  const noFiles = row();
  noFiles.steps!.sent = { files_wanted: { kind: "warning", link_ends_at: "" } };
  assertEquals(deletionNextStep(noFiles, at(90)).do, "none", "the files can still come on the day");
  assertEquals(deletionNextStep(noFiles, at(91)).do, "hold");
  const closingBounced = row();
  closingBounced.steps!.closed_at = at(90).toISOString();
  closingBounced.steps!.sent = { email4: { at: at(90).toISOString(), delivered: false } };
  assertEquals(deletionNextStep(closingBounced, at(95)).do, "hold");
});

Deno.test("a late first email moves the whole timetable: always 30 days before closing, and the email says only that date", () => {
  assertEquals(deletionNextStep(row(), at(60.9)), { do: "send", email: "email1" });
  assertEquals(deletionNextStep(row({ steps: null }), at(200)), { do: "start", stoppedAt: at(0).toISOString() });
  const r = row();
  assertEquals(deletionNextStep(r, at(200)), { do: "start", stoppedAt: at(140).toISOString() });
  r.steps!.stopped_at = at(140).toISOString();
  assertEquals(deletionNextStep(r, at(200)), { do: "send", email: "email1" });
  r.steps!.sent.email1 = { at: at(200).toISOString(), delivered: true };
  assertEquals(deletionNextStep(r, at(220)).do, "none");
  assertEquals(deletionNextStep(r, at(221)).do, "want_files");
  const extra = row({ reason: "unpaid", paid_before: true });
  assertEquals(deletionNextStep(extra, at(200)), { do: "start", stoppedAt: at(110).toISOString() });
  for (const language of ["en", "he"] as const) {
    const m = deletionEmail({ email: "email1", language, studioName: "Studio", reason: "unpaid", paidBefore: true, stoppedAt: stopped + 110 * DAY, originalStoppedAt: stopped, planUrl: "https://x/plan" });
    assertEquals(/90|120|platform\.deletion/.test(m.html), false, language);
  }
});

Deno.test("the emails say the dates, the extra month and the kept copy, in both languages, without 'failed' or 'debt'", () => {
  for (const language of ["en", "he"] as const) {
    for (const email of ["email1", "email2", "email3", "email4"] as const) {
      const m = deletionEmail({ email, language, studioName: "Studio", reason: "unpaid", paidBefore: true, stoppedAt: stopped, originalStoppedAt: stopped, planUrl: "https://x/plan", filesUrl: "https://x/files#t", attached: true, restoreBy: at(122).toISOString() });
      assertEquals(m.subject.includes("platform.deletion"), false, `${language} ${email} subject`);
      assertEquals(m.html.includes("platform.deletion"), false, `${language} ${email} body`);
      assertEquals(/failed|overdue|debt/i.test(m.html), false);
    }
  }
  const first = deletionEmail({ email: "email1", language: "en", studioName: "Studio", reason: "trial", paidBefore: false, stoppedAt: stopped, originalStoppedAt: stopped, planUrl: "https://x/plan" });
  assertEquals(first.html.includes("90 days"), true);
  assertEquals(first.html.includes("13 months"), true);
  const extra = deletionEmail({ email: "email1", language: "en", studioName: "Studio", reason: "unpaid", paidBefore: true, stoppedAt: stopped, originalStoppedAt: stopped, planUrl: "https://x/plan" });
  assertEquals(extra.html.includes("extra month"), true);
  assertEquals(extra.html.includes("Update my card"), true);
});

Deno.test("a late files email moves the closing day: always 7 days after it, and a last day after the 1-day email", () => {
  const r = row();
  r.files = [files("warning")];
  r.steps!.sent = { files_wanted: { kind: "warning", link_ends_at: "" }, email2: { at: at(88).toISOString(), delivered: true } };
  assertEquals(deletionNextStep(r, at(90)).do, "none", "not closed 2 days after the files");
  assertEquals(deletionNextStep(r, at(94)), { do: "send", email: "email3" });
  r.steps!.sent.email3 = { at: at(94).toISOString(), delivered: true };
  assertEquals(deletionNextStep(r, at(94.9)).do, "none");
  assertEquals(deletionNextStep(r, at(95)).do, "close");
  const missed = row();
  missed.steps!.sent = { files_wanted: { kind: "warning", link_ends_at: "" }, email2: { at: at(83).toISOString(), delivered: true } };
  assertEquals(deletionNextStep(missed, at(90)), { do: "send", email: "email3" }, "a missed 1-day email goes before closing");
  missed.steps!.sent.email3 = { at: at(90).toISOString(), delivered: true };
  assertEquals(deletionNextStep(missed, at(90.5)).do, "none");
  assertEquals(deletionNextStep(missed, at(91)).do, "close");
});

Deno.test("a closed studio whose closing files never come is held, not left waiting", () => {
  const r = row();
  r.steps!.closed_at = at(90).toISOString();
  r.steps!.sent = { files_wanted: { kind: "closing", link_ends_at: "", at: at(90).toISOString() } };
  assertEquals(deletionNextStep(r, at(91)).do, "none");
  assertEquals(deletionNextStep(r, at(92)).do, "hold");
});

/** One day's run for a studio due to be deleted: what was done, in order. */
async function purgeDay(over: { purgeError?: string; domainError?: boolean; left?: unknown[] }) {
  const did: string[] = [];
  const due = row({ files: [files("warning"), files("closing")] });
  due.steps!.closed_at = at(90).toISOString();
  due.steps!.sent = { files_wanted: { kind: "closing", link_ends_at: "" }, email4: { at: at(91).toISOString(), delivered: true } };
  const saved = { eq: () => Object.assign(Promise.resolve({ error: null }), { is: () => Promise.resolve({ error: null }) }) };
  const service = {
    rpc: (name: string) => {
      if (name === "studio_deletion_files_left") return Promise.resolve({ data: over.left ?? [], error: null });
      if (name === "studio_deletion_due") return Promise.resolve({ data: over.left ? [] : [due], error: null });
      did.push("purge");
      return Promise.resolve(over.purgeError ? { data: null, error: { message: over.purgeError } } : { data: { files: [["photos", "t1/a.jpg"]], domains: ["cf1"] }, error: null });
    },
    storage: { from: () => ({ remove: (paths: string[]) => { did.push(`files ${paths}`); return Promise.resolve({ data: [], error: null }); } }) },
    from: () => ({ update: () => { did.push("done"); return saved; } }),
  };
  const never = () => { throw new Error("not expected"); };
  const counts = await runStudioDeletion(service as never, {
    now: () => at(93), admins: never, planUrl: never, filesUrl: never, send: never, tellOwner: never,
    removeCustomDomains: (ids) => { did.push(`domains ${ids}`); return over.domainError ? Promise.reject(new Error("no answer")) : Promise.resolve(); },
  });
  return { did, failed: counts.failed ?? 0 };
}

Deno.test("a refused deletion leaves the studio's own web address and files alone", async () => {
  assertEquals(await purgeDay({ purgeError: "this studio is held: payment_waiting" }), { did: ["purge"], failed: 1 });
});

Deno.test("the web address goes only after the deletion; if that fails it is not marked done, and is tried again the next day", async () => {
  assertEquals(await purgeDay({}), { did: ["purge", "files t1/a.jpg", "domains cf1", "done"], failed: 0 });
  assertEquals(await purgeDay({ domainError: true }), { did: ["purge", "files t1/a.jpg", "domains cf1"], failed: 1 });
  assertEquals(await purgeDay({ left: [{ tenant_id: "t1", domains: ["cf1"], files: [] }] }), { did: ["domains cf1", "done"], failed: 0 });
});
