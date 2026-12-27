/**
 * Thank-you emails to clients (owner, 16 Dec 2026: "super duper incredibly important").
 * Pure, plain text: the announcement layout escapes it. Each goes in the client's language.
 *
 *  - Payment screenshot received (any payment page or photo order).
 *  - Thank you for signing up, when the family pays the studio directly (Bit, bank, cash, cheque).
 *    They are enrolled only once the payment is confirmed (owner, 16 Dec), so it says how to pay.
 *    Card payments already get "Your enrolment is confirmed" (finalise-payment.ts).
 *  - Signed form received: the health declaration, or the studio's other signed form.
 *    Never repeats what was answered on the form.
 */
import { isolateIn } from "../bidi.ts";
import type { Language } from "../email-dist/i18n/languages.js";
import { copyIn } from "../email-dist/i18n/copy.js";

function greeting(language: Language, name: string): string {
  const n = name.trim();
  const t = copyIn(language);
  return n ? t("thanks.greeting_named", { name: isolateIn(language, n) }) : t("thanks.greeting");
}

/** The client sent a payment screenshot. */
export function buildClientProofThanksEmail(i: {
  language: Language;
  studioName: string;
  recipientName: string;
  /** What the payment is for: the request's label, the class name or "3 photos". */
  what: string;
  /** Empty when not known. */
  totalFormatted: string;
}): { subject: string; body: string } {
  const t = copyIn(i.language);
  const what = isolateIn(i.language, i.what);
  const total = i.totalFormatted;
  const forWhat = what && total
    ? t("thanks.proof.for_what_total", { what, total })
    : what
    ? t("thanks.proof.for_what", { what })
    : total
    ? t("thanks.proof.for_total", { total })
    : "";
  return {
    subject: t("thanks.proof.subject", { studio: i.studioName }),
    body: `${greeting(i.language, i.recipientName)}\n\n` + t("thanks.proof.got", { for: forWhat }) + "\n\n" + t("thanks.proof.then"),
  };
}

export type EnrolPayStage =
  /** Bit / bank transfer picked: pay, then send the screenshot on the link. */
  | "send_proof"
  /** Cash / cheque picked: pay the studio. */
  | "pay_studio"
  /** The screenshot came with the enrolment: nothing left to do. */
  | "proof_sent";

export interface ClassLines {
  day?: string;
  time?: string;
  startDate?: string;
}

function classLines(language: Language, c: ClassLines): string {
  const t = copyIn(language);
  const rows = [
    c.day && t("thanks.class_day", { value: c.day }),
    c.time && t("thanks.class_time", { value: c.time }),
    c.startDate && t("thanks.class_start", { value: c.startDate }),
  ];
  return rows.filter(Boolean).join("\n");
}

/** The family enrolled and pays the studio directly (not by card). */
export function buildClientEnrolThanksEmail(i: {
  language: Language;
  studioName: string;
  recipientName: string;
  /** The child's name when a parent enrolled them; null when the client enrolled themselves. */
  studentName: string | null;
  className: string;
  /** Empty when not known. */
  totalFormatted: string;
  /** "by Bit" / "בביט"; empty when not known. */
  payHow: string;
  stage: EnrolPayStage;
  classDetails: ClassLines;
  /** The enrolment pay page, where the screenshot is sent. */
  payUrl: string;
}): { subject: string; body: string } {
  const t = copyIn(i.language);
  const details = classLines(i.language, i.classDetails);
  const cls = isolateIn(i.language, i.className);
  const opening = i.studentName
    ? t("thanks.enrol.opening_student", { class: cls, student: isolateIn(i.language, i.studentName) })
    : t("thanks.enrol.opening", { class: cls });
  const pay = { amount: i.totalFormatted ? ` ${i.totalFormatted}` : "", how: i.payHow ? ` ${i.payHow}` : "", url: i.payUrl };
  const next = t(`thanks.enrol.${i.stage}`, pay);
  return {
    subject: i.studentName
      ? t("thanks.enrol.subject_student", { student: i.studentName, studio: i.studioName })
      : t("thanks.enrol.subject", { studio: i.studioName }),
    body: `${greeting(i.language, i.recipientName)}\n\n${opening}\n\n${next}${details ? `\n\n${details}` : ""}`,
  };
}

/** A signed form came in. Health declaration wording when the studio asks for one. */
export function buildClientFormSignedEmail(i: {
  language: Language;
  studioName: string;
  recipientName: string;
  /** Whose form it is; null when the signer signed for themselves. */
  studentName: string | null;
  healthDeclaration: boolean;
}): { subject: string; body: string } {
  const t = copyIn(i.language);
  const whose = (name: string | null) =>
    name ? t("thanks.form.whose_student", { name }) : t("thanks.form.whose_self");
  const inBody = whose(i.studentName && isolateIn(i.language, i.studentName));
  const inSubject = whose(i.studentName);
  const kind = i.healthDeclaration ? "health" : "form";
  return {
    subject: t(`thanks.form.${kind}_subject`, { whose: inSubject, studio: i.studioName }),
    body: `${greeting(i.language, i.recipientName)}\n\n` + t(`thanks.form.${kind}_body`, { whose: inBody }),
  };
}
