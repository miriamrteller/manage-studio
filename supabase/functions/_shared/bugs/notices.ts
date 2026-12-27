/**
 * Bug emails to a studio admin (owner, 24 and 27 Dec 2026): "we found a problem and we're fixing
 * it", then "fixed" once the fix is live. The rules are in packages/shared/src/bugNotices.ts.
 *
 * A notice is one row of platform_bug_notices: one studio, one GitHub issue (unique, so a studio
 * never gets a second pair for the same problem). The run that confirmed the bug hands it in
 * through idea-plan (planner key) with the text in English and Hebrew, written for that studio
 * only. The first email goes at once; the hourly run-idea-steps sends "fixed" once the deployed
 * code lists the issue in FIXED_BUGS and has done so for FIX_SETTLE_HOURS.
 *
 * Every write uses the service role and is filtered on the step it expects, so two runs at once
 * cannot send the same email twice.
 */
import { z } from "npm:zod@4.6.7";
import { sendHtmlEmail } from "../email-client.ts";
import { DEFAULT_SUPPORT_EMAIL } from "../problem-report-email.ts";
import { directionOf, languageOf, type Language } from "../email-dist/i18n/languages.js";
import { copyIn } from "../email-dist/i18n/copy.js";
import { isReleaseIdFor } from "../email-dist/releases.js";
import { studioDate } from "../email-dist/studioTime.js";
import {
  BUG_NOTICE_LIMITS,
  BUG_NOTICE_RELEASE_ID,
  bugIsFixed,
  type BugNoticeStep,
  type BugNoticeText,
  FIXED_BUGS,
  nextBugEmail,
} from "../email-dist/bugNotices.js";
import { isEarlyTenant } from "../ideas/flow.ts";

// deno-lint-ignore no-explicit-any -- the service client's builder types are not worth threading through
type Service = { from: (t: string) => any };

const part = z.string().trim().min(1).max(BUG_NOTICE_LIMITS.part);
const textSchema = z.object({
  topic: z.string().trim().min(1).max(BUG_NOTICE_LIMITS.topic),
  what_wrong: part,
  affects: part,
  meanwhile: part,
  works_now: part,
  todo: z.string().trim().max(BUG_NOTICE_LIMITS.part).default(""),
});

/** What the run that confirmed a bug hands in for one studio. */
export const bugNoticeSchema = z.object({
  tenant_id: z.string().uuid(),
  issue: z.number().int().positive(),
  feedback_id: z.string().uuid().optional(),
  text: z.object({ en: textSchema, he: textSchema }),
});
export type BugNoticeSubmission = z.infer<typeof bugNoticeSchema>;

export interface BugNoticeRow {
  id: string;
  tenant_id: string;
  feedback_id: string | null;
  issue: number;
  text: Record<string, BugNoticeText>;
  confirmed_sent_at: string | null;
  fix_seen_at: string | null;
  fixed_sent_at: string | null;
}
const COLUMNS = "id, tenant_id, feedback_id, issue, text, confirmed_sent_at, fix_seen_at, fixed_sent_at";

export interface BugEmail {
  subject: string;
  html: string;
}

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string);
const oneLine = (s: string) => s.replace(/[\r\n]+/g, " ").trim();

/** The email for one step, in the admin's language (English text when there is none in it). */
export function bugEmail(step: BugNoticeStep, i: { language: Language; name: string | null; text: Record<string, BugNoticeText> }): BugEmail {
  const t = copyIn(i.language);
  const x = i.text[i.language] ?? i.text.en;
  const topic = oneLine(x.topic);
  const p = (l: string) => `<p style="margin:0 0 12px">${esc(l)}</p>`;
  const labelled = (pairs: Array<[string, string]>) =>
    `<p style="margin:0 0 12px">${pairs.map(([k, v]) => `<strong>${esc(t(`bug_notice.${k}`))}</strong> ${esc(v)}`).join("<br>")}</p>`;
  const todo = x.todo.trim() || t("bug_notice.todo_none");
  const greeting = i.name ? t("bug_notice.greeting_named", { name: oneLine(i.name) }) : t("bug_notice.greeting");

  let subject: string;
  let body: string;
  if (step === "confirmed") {
    subject = t("bug_notice.confirmed_subject", { topic });
    body = p(t("bug_notice.confirmed_line"))
      + labelled([["what_wrong", x.what_wrong], ["affects", x.affects], ["meanwhile", x.meanwhile]])
      + p(t("bug_notice.confirmed_after"));
  } else if (step === "fixed") {
    subject = t("bug_notice.fixed_subject", { topic });
    body = p(t("bug_notice.fixed_line", { topic })) + labelled([["works_now", x.works_now], ["todo", todo]]) + p(t("bug_notice.thanks"));
  } else {
    subject = t("bug_notice.found_fixed_subject", { topic });
    body = p(t("bug_notice.found_fixed_line"))
      + labelled([["what_wrong", x.what_wrong], ["affects", x.affects], ["works_now", x.works_now], ["todo", todo]])
      + p(t("bug_notice.thanks"));
  }
  const dir = directionOf(i.language);
  return {
    subject: oneLine(subject).slice(0, 150),
    html: `<!doctype html><html dir="${dir}"><body style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5;color:#1f2937;max-width:560px">`
      + p(greeting) + body + `</body></html>`,
  };
}

/** The studio's admin: email, language and first name (from their own people record). */
async function studioAdmin(service: Service, tenantId: string): Promise<{ email: string; language: Language; name: string | null } | null> {
  const { data } = await service
    .from("user_profiles")
    .select("id, email, language")
    .eq("tenant_id", tenantId)
    .contains("role", ["tenant_admin"])
    .eq("is_platform_support", false)
    .not("email", "is", null)
    .limit(1)
    .maybeSingle();
  if (!data?.email) return null;
  const { data: person } = await service
    .from("people")
    .select("name")
    .eq("tenant_id", tenantId)
    .eq("user_profile_id", data.id)
    .limit(1)
    .maybeSingle();
  const first = ((person?.name as string | undefined) ?? "").trim().split(/\s+/)[0] || null;
  return { email: data.email as string, language: languageOf(data.language as string | null, "he"), name: first };
}

async function emailsOn(service: Service, tenantId: string, today: string): Promise<boolean> {
  const { data } = await service.from("tenants").select("early_features, subdomain").eq("id", tenantId).maybeSingle();
  return !!data && isReleaseIdFor(BUG_NOTICE_RELEASE_ID, today, isEarlyTenant(data));
}

/** Records a step as sent, only if nobody else did. True when this call claimed it. */
async function claim(service: Service, row: BugNoticeRow, step: BugNoticeStep, now: Date): Promise<boolean> {
  const at = now.toISOString();
  const patch = step === "confirmed" ? { confirmed_sent_at: at } : step === "fixed" ? { fixed_sent_at: at } : { confirmed_sent_at: at, fixed_sent_at: at };
  let q = service.from("platform_bug_notices").update(patch).eq("id", row.id).is("fixed_sent_at", null);
  if (step !== "fixed") q = q.is("confirmed_sent_at", null);
  const { data, error } = await q.select("id");
  if (error) {
    console.error("bug notices: update failed", error.message);
    return false;
  }
  return Array.isArray(data) && data.length > 0;
}

/** Sends the step's email (claimed first, so never twice) and moves the studio's bug report along. */
async function sendStep(service: Service, row: BugNoticeRow, step: BugNoticeStep, now: Date): Promise<boolean> {
  const admin = await studioAdmin(service, row.tenant_id);
  if (!admin) {
    console.error("bug notices: no admin email for a studio");
    return false;
  }
  const from = Deno.env.get("NOTIFICATION_FROM_EMAIL")?.trim();
  if (!from) {
    console.error("bug notices: NOTIFICATION_FROM_EMAIL is not set");
    return false;
  }
  if (!(await claim(service, row, step, now))) return false;
  const email = bugEmail(step, { language: admin.language, name: admin.name, text: row.text });
  try {
    await sendHtmlEmail({
      to: admin.email,
      from,
      replyTo: Deno.env.get("SUPPORT_EMAIL")?.trim() || DEFAULT_SUPPORT_EMAIL,
      subject: email.subject,
      html: email.html,
    });
  } catch (err) {
    console.error("bug notices: email failed", err instanceof Error ? err.message : err);
  }
  if (row.feedback_id) {
    await service.from("studio_feedback").update({ status: step === "confirmed" ? "planned" : "done" })
      .eq("id", row.feedback_id).eq("kind", "bug").in("status", step === "confirmed" ? ["new"] : ["new", "planned"]);
  }
  return true;
}

/**
 * Stores a confirmed bug's notice for one studio and sends what is due now. "exists" when this
 * studio already has a notice for the issue (one pair per problem per studio).
 */
export async function acceptBugNotice(
  service: Service,
  body: BugNoticeSubmission,
  now = new Date(),
): Promise<"sent" | "waiting" | "exists" | "not_found"> {
  const { data: tenant } = await service.from("tenants").select("id").eq("id", body.tenant_id).maybeSingle();
  if (!tenant) return "not_found";
  if (body.feedback_id) {
    const { data: report } = await service.from("studio_feedback").select("id")
      .eq("id", body.feedback_id).eq("tenant_id", body.tenant_id).eq("kind", "bug").maybeSingle();
    if (!report) return "not_found";
  }
  const { data, error } = await service
    .from("platform_bug_notices")
    .insert({ tenant_id: body.tenant_id, issue: body.issue, feedback_id: body.feedback_id ?? null, text: body.text })
    .select(COLUMNS)
    .single();
  if (error) {
    if (error.code === "23505") return "exists";
    throw new Error(`bug notices: insert failed: ${error.message}`);
  }
  const row = data as BugNoticeRow;
  if (!(await emailsOn(service, row.tenant_id, studioDate(now)))) return "waiting";
  // A fix already live gets the single "found and fixed" email from the hourly run once settled.
  if (bugIsFixed(row.issue)) return "waiting";
  return (await sendStep(service, row, "confirmed", now)) ? "sent" : "waiting";
}

/** The hourly step: notes fixes that went live (or were rolled back) and sends what is due. */
export async function runBugNotices(service: Service, now = new Date(), fixed: readonly number[] = FIXED_BUGS): Promise<Record<string, number>> {
  const counts = { confirmed: 0, fixed: 0, found_and_fixed: 0 };
  const { data } = await service.from("platform_bug_notices").select(COLUMNS).is("fixed_sent_at", null).limit(200);
  const today = studioDate(now);
  for (const row of (data ?? []) as BugNoticeRow[]) {
    const live = bugIsFixed(row.issue, fixed);
    let since = row.fix_seen_at;
    if (live && !since) {
      since = now.toISOString();
      await service.from("platform_bug_notices").update({ fix_seen_at: since }).eq("id", row.id).is("fix_seen_at", null);
    } else if (!live && since) {
      since = null;
      await service.from("platform_bug_notices").update({ fix_seen_at: null }).eq("id", row.id);
    }
    const step = nextBugEmail(row, since, now);
    if (!step || !(await emailsOn(service, row.tenant_id, today))) continue;
    if (await sendStep(service, row, step, now)) counts[step]++;
  }
  return counts;
}
