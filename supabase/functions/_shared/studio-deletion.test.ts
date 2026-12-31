import { assertEquals } from "jsr:@std/assert@1";
import { deletionEmail, deletionNextStep, type DueRow, type FilesRow } from "./studio-deletion.ts";

const DAY = 86_400_000;
const stopped = Date.parse("2027-01-01T00:00:00Z");
const at = (days: number) => new Date(stopped + days * DAY);

function row(over: Partial<DueRow> = {}): DueRow {
  return {
    tenant_id: "t1", name: "Studio", language: "en", stopped_at: new Date(stopped).toISOString(), reason: "trial",
    paid_before: false, needs_notice: false, notice_sent_at: null, hold: null, switched_on: true, files: [],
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
  for (const hold of ["running_plan", "kept", "took_money", "hq", "set_up_by_opalswift", "no_notice"]) {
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

Deno.test("a missed day never sends the first warning late, and an existing studio waits for its notice", () => {
  assertEquals(deletionNextStep(row(), at(84)).do, "want_files");
  const old = row({ needs_notice: true, notice_sent_at: null, steps: null });
  assertEquals(deletionNextStep(old, at(100)).do, "none");
  const told = row({ needs_notice: true, notice_sent_at: at(50).toISOString(), steps: null });
  assertEquals(deletionNextStep(told, at(100)), { do: "start", stoppedAt: at(80).toISOString() });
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
