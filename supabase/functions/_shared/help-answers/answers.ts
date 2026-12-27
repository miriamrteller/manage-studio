/**
 * Help questions answered from the code (owner, 24 Dec 2026).
 *
 * The scheduled run that handles questions Ask OpalSwift couldn't answer hands in the answer
 * through idea-plan (planner key): { help_answer: { id, answer, fixed_note } }. It is stored on
 * a help question that is still new and shows on Platform > Feedback under "Answers ready for
 * you". The owner may edit it, reply by email herself, close it, or press Send answer.
 *
 * Sending answers to studios waits for the owner's own yes: until HELP_ANSWER_SENDING is true,
 * sendHelpAnswer refuses (owner, 27 Dec 2026: her yes covered only the bug emails).
 */
import { z } from "npm:zod@4.6.7";
import { sendHtmlEmail } from "../email-client.ts";
import { DEFAULT_SUPPORT_EMAIL } from "../problem-report-email.ts";
import { directionOf, languageOf, type Language } from "../email-dist/i18n/languages.js";
import { copyIn } from "../email-dist/i18n/copy.js";
import { HELP_ANSWER_SENDING, helpQuestionText, MAX_HELP_ANSWER_CHARS } from "../email-dist/feedback.js";

// deno-lint-ignore no-explicit-any -- the service client's builder types are not worth threading through
type Service = { from: (t: string) => any };

/** What the answering run hands in for one question. */
export const helpAnswerSchema = z.object({
  id: z.string().uuid(),
  answer: z.string().trim().min(1).max(MAX_HELP_ANSWER_CHARS),
  /** For the owner: what was fixed so the next person gets the answer straight away. */
  fixed_note: z.string().trim().max(600).default(""),
});
export type HelpAnswerSubmission = z.infer<typeof helpAnswerSchema>;

/** Stores the answer on a help question that is still new and not yet sent. */
export async function acceptHelpAnswer(service: Service, body: HelpAnswerSubmission, now = new Date()): Promise<"stored" | "not_open"> {
  const { data, error } = await service
    .from("studio_feedback")
    .update({ help_answer: body.answer, help_fixed_note: body.fixed_note || null, help_answered_at: now.toISOString() })
    .eq("id", body.id)
    .eq("kind", "help")
    .eq("status", "new")
    .is("help_sent_at", null)
    .select("id");
  if (error) throw new Error(`help answers: update failed: ${error.message}`);
  return Array.isArray(data) && data.length ? "stored" : "not_open";
}

export interface HelpEmail {
  subject: string;
  html: string;
}

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string);

/** "The answer to your question", in the studio admin's language, as drawn. */
export function helpAnswerEmail(i: { language: Language; name: string | null; question: string; answer: string; learned: boolean }): HelpEmail {
  const t = copyIn(i.language);
  const p = (l: string, style = "") => `<p style="margin:0 0 12px${style}">${esc(l)}</p>`;
  const paragraphs = i.answer.split(/\n{2,}/).map((x) => x.trim()).filter(Boolean);
  return {
    subject: t("help_answer.subject"),
    html: `<!doctype html><html dir="${directionOf(i.language)}"><body style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5;color:#1f2937;max-width:560px">`
      + p(i.name ? t("help_answer.greeting_named", { name: i.name }) : t("help_answer.greeting"))
      + p(t("help_answer.line"))
      + p(`"${helpQuestionText(i.question).trim()}"`, ";font-style:italic")
      + paragraphs.map((x) => p(x)).join("")
      + (i.learned ? p(t("help_answer.learned")) : "")
      + `</body></html>`,
  };
}

/**
 * Sends the stored answer to the admin who asked, and closes the question. "off" while sending
 * answers waits for the owner's yes.
 */
export async function sendHelpAnswer(
  service: Service,
  id: string,
  now = new Date(),
  sendingOn = HELP_ANSWER_SENDING,
): Promise<"sent" | "off" | "not_open" | "no_recipient"> {
  if (!sendingOn) return "off";
  const { data: row } = await service
    .from("studio_feedback")
    .select("id, tenant_id, sent_by, message, help_answer, help_fixed_note")
    .eq("id", id).eq("kind", "help").eq("status", "new").is("help_sent_at", null)
    .maybeSingle();
  if (!row?.help_answer) return "not_open";
  const { data: profile } = row.sent_by
    ? await service.from("user_profiles").select("id, email, language").eq("id", row.sent_by).maybeSingle()
    : { data: null };
  const from = Deno.env.get("NOTIFICATION_FROM_EMAIL")?.trim();
  if (!profile?.email || !from) return "no_recipient";
  const { data: person } = await service.from("people").select("name")
    .eq("tenant_id", row.tenant_id).eq("user_profile_id", profile.id).limit(1).maybeSingle();
  const { data: claimed } = await service.from("studio_feedback")
    .update({ help_sent_at: now.toISOString(), status: "done" })
    .eq("id", id).eq("status", "new").is("help_sent_at", null).select("id");
  if (!Array.isArray(claimed) || !claimed.length) return "not_open";
  const email = helpAnswerEmail({
    language: languageOf(profile.language as string | null, "he"),
    name: ((person?.name as string | undefined) ?? "").trim().split(/\s+/)[0] || null,
    question: row.message as string,
    answer: row.help_answer as string,
    learned: !!row.help_fixed_note,
  });
  await sendHtmlEmail({
    to: profile.email as string,
    from,
    replyTo: Deno.env.get("SUPPORT_EMAIL")?.trim() || DEFAULT_SUPPORT_EMAIL,
    subject: email.subject,
    html: email.html,
  });
  return "sent";
}
