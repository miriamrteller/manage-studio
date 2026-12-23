import {
  NOTICE_EMAIL_SHELLS,
  NOTICE_PLACEHOLDER,
  type NoticeEmailKey,
  type NoticeEmailValues,
} from "./notice-email-shells/generated.ts";
import { formDocumentForStudio } from "./email-dist/legal/signed-template.js";
import { applyEmailBrand } from "./email-brand.ts";
import { languageOf, type Language } from "./email-dist/i18n/languages.js";

/**
 * The code email, class cancelled, form cancelled and the age check notice, rendered
 * without React. React Email fails in the Edge runtime when a function's import map
 * pins @react-email/components 1.x (react and react-dom resolve to different
 * versions), so the HTML is pre-rendered in Node by scripts/build-notice-email-shells.mjs
 * and filled in here.
 */

interface Colours {
  primaryColor: string;
  accentColor: string;
}

export interface RenderedNotice {
  html: string;
  subject: string;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function fill(
  key: NoticeEmailKey,
  language: Language,
  variant: string,
  schoolName: string,
  values: NoticeEmailValues,
  colours: Colours,
): RenderedNotice {
  const byVariant = NOTICE_EMAIL_SHELLS[key][languageOf(language)];
  const shell = byVariant[variant];
  if (!shell) throw new Error(`No ${key} email shell for ${language}/${variant}`);

  const all: NoticeEmailValues = {
    ...values,
    schoolName,
    primary: colours.primaryColor,
    accent: colours.accentColor,
  };

  let html = shell.html;
  for (const [name, token] of Object.entries(NOTICE_PLACEHOLDER)) {
    html = html.split(token).join(escapeHtml(all[name as keyof NoticeEmailValues] ?? ""));
  }
  for (const [cssVar, hex] of [
    ["var(--email-primary)", escapeHtml(colours.primaryColor)],
    ["var(--email-accent)", escapeHtml(colours.accentColor)],
    ["var(--email-text)", "#1f2937"],
    ["var(--email-neutral)", "#6b7280"],
  ]) {
    html = html.split(cssVar).join(hex);
  }
  html = applyEmailBrand(html, colours.primaryColor, colours.accentColor);

  // A subject is plain text, not HTML: no escaping. The React path left {className}
  // and {studentName} unfilled in subjects; they are filled here.
  const subject = shell.subject
    .split(NOTICE_PLACEHOLDER.schoolName).join(schoolName)
    .split("{schoolName}").join(schoolName)
    .split("{studioName}").join(schoolName)
    .split("{className}").join(values.className ?? "")
    .split("{studentName}").join(values.studentName ?? "");

  return { html, subject };
}

export type OtpUsageContext = "email_verification" | "whatsapp_verification" | "security_reset";

export function renderOtpNotice(input: Colours & {
  language: Language;
  schoolName: string;
  code: string;
  expiresInMinutes: number;
  recipientName?: string;
  usageContext?: OtpUsageContext;
}): RenderedNotice {
  const context = input.usageContext ?? "email_verification";
  const code = input.code.replace(/\s/g, "");
  return fill(
    "otp",
    input.language,
    `${context}:${input.recipientName ? "named" : "unnamed"}`,
    input.schoolName,
    {
      recipientName: input.recipientName ?? "",
      code,
      codeSpaced: code.split("").join(" "),
      expiresInMinutes: String(input.expiresInMinutes),
    },
    input,
  );
}

export function renderClassCancellationNotice(input: Colours & {
  language: Language;
  schoolName: string;
  recipientName: string;
  className: string;
  cancelledDate: string;
  cancellationReason?: string;
  makeupCreditAmount?: string;
  rebookUrl?: string;
}): RenderedNotice {
  return fill(
    "class_cancellation",
    input.language,
    `${input.cancellationReason ? "reason" : "no-reason"}:${input.rebookUrl ? "rebook" : "no-rebook"}`,
    input.schoolName,
    {
      recipientName: input.recipientName,
      className: input.className,
      cancelledDate: input.cancelledDate,
      cancellationReason: input.cancellationReason ?? "",
      // Same default as ClassCancellationEmail.
      makeupCreditAmount: input.makeupCreditAmount || "full credit",
      rebookUrl: input.rebookUrl ?? "",
    },
    input,
  );
}

export function renderWaiverCancelledNotice(input: Colours & {
  language: Language;
  schoolName: string;
  /** tenants.skin; with healthDeclarations names the form (formDocumentForStudio). */
  vertical?: string | null;
  healthDeclarations?: boolean | null;
  recipientName: string;
  className: string;
  refundNote: string;
}): RenderedNotice {
  const kind = formDocumentForStudio(input.vertical, { healthDeclarations: input.healthDeclarations });
  return fill(
    "waiver_cancelled",
    input.language,
    kind,
    input.schoolName,
    { recipientName: input.recipientName, className: input.className, refundNote: input.refundNote },
    input,
  );
}

/** Same cell as EnrolmentAgeReviewRequestedEmail: "age / range", the age, the range, or "—". */
export function ageReviewAgeDisplay(studentAge: unknown, classAgeRange: string | undefined): string {
  const age = typeof studentAge === "number"
    ? studentAge
    : typeof studentAge === "string" && studentAge !== ""
    ? studentAge
    : undefined;
  if (age != null && classAgeRange) return `${age} / ${classAgeRange}`;
  if (age != null) return String(age);
  return classAgeRange ?? "—";
}

export function renderAgeReviewRequestedNotice(input: Colours & {
  language: Language;
  schoolName: string;
  studentName: string;
  className: string;
  studentAge?: number | string;
  classAgeRange?: string;
  parentNote: string;
  reviewUrl: string;
}): RenderedNotice {
  return fill(
    "enrolment_age_review_requested",
    input.language,
    "default",
    input.schoolName,
    {
      studentName: input.studentName,
      className: input.className,
      ageDisplay: ageReviewAgeDisplay(input.studentAge, input.classAgeRange),
      parentNote: input.parentNote,
      reviewUrl: input.reviewUrl,
    },
    input,
  );
}
