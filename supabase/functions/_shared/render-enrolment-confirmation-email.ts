import { formDocumentForStudio } from "./email-dist/legal/signed-template.js";
import { applyEnrolmentConfirmationShell, ENROLMENT_CONFIRMATION_SHELLS, type EnrolmentConfirmationVariant } from "./enrolment-confirmation-email-shells/generated.ts";
import { applyEmailBrand } from "./email-brand.ts";
import { insertBeforeParagraph, isHttpLink, replaceParagraphText, signInBlockHtml } from "./sign-in-email-block.ts";
import {
  EMAIL_TEMPLATE_NAMES,
  getEmailStrings,
  interpolateTemplate,
} from "./email-dist/i18n/email.js";
import { isolate } from "./bidi.ts";
import { localeFor } from "./email-dist/format.js";
import { languageOf, type Language } from "./email-dist/i18n/languages.js";

export interface RenderEnrolmentConfirmationInput {
  language: Language;
  schoolName: string;
  recipientName: string;
  studentName: string;
  showStudentRow: boolean;
  className: string;
  /** What was bought isn't a class (a package, service or project): "booking" wording, never "enrolment" or "class". */
  isBooking?: boolean;
  classDetails?: {
    day?: string;
    time?: string;
    startDate?: string;
    teacher?: string;
  };
  location?: string;
  paymentSummary: {
    amountFormatted: string;
    paidOnFormatted: string;
    paymentMethodLabel: string;
  };
  pendingWaiver: boolean;
  /** tenants.skin: dance studios name the document a health declaration. */
  /** tenants.health_declaration: the studio's own Forms to sign setting (NULL: its skin's default). */
  healthDeclarations?: boolean | null;
  vertical?: string | null;
  signUrl?: string;
  /** 3-day sign-in link to the client's page (client-login.ts). Unset: no button. */
  signInUrl?: string;
  deadlineDate?: string;
  /** The studio's own words (emailTexts enrolment_confirmation): in place of "Please contact us ...". */
  words?: { message?: string | null; signoff?: string | null };
  primaryColor: string;
  accentColor: string;
}

function str(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

/**
 * Puts the sign-in button just above the closing "Please contact us" line. The shells
 * are pre-rendered, so the line is found by its text; if it is not there, the email
 * goes without the button.
 */
export function insertSignInBlock(
  html: string,
  params: { language: Language; signInUrl?: string; primaryColor: string },
): string {
  if (!isHttpLink(params.signInUrl)) return html;
  const strings = getEmailStrings(params.language, EMAIL_TEMPLATE_NAMES.ENROLMENT_CONFIRMATION);
  const note = str(strings.confirmation_note);
  const body = str(strings.sign_in_body);
  const cta = str(strings.sign_in_cta);
  if (!note || !body || !cta) return html;
  return insertBeforeParagraph(
    html,
    note,
    signInBlockHtml({ body, cta, url: params.signInUrl, color: params.primaryColor }),
  );
}

/** The studio's message in place of our "Please contact us" line, then its sign-off. */
function withOwnWords(html: string, language: Language, words: RenderEnrolmentConfirmationInput["words"]): string {
  const message = words?.message?.trim();
  const signoff = words?.signoff?.trim();
  if (!message && !signoff) return html;
  const note = str(getEmailStrings(language, EMAIL_TEMPLATE_NAMES.ENROLMENT_CONFIRMATION).confirmation_note);
  if (!note) return html;
  return replaceParagraphText(html, note, [message || note, signoff].filter(Boolean).join("\n\n"));
}

function formatDeadline(deadlineDate: string | undefined, language: Language): string | undefined {
  if (!deadlineDate) return undefined;
  const d = new Date(deadlineDate);
  if (Number.isNaN(d.getTime())) return undefined;
  return d.toLocaleDateString(localeFor(language), {
    weekday: "long",
    year: "numeric",
    month: "long",
    day: "numeric",
  });
}

function buildHeadline(
  language: Language,
  input: {
    pendingWaiver: boolean;
    showStudentRow: boolean;
    className: string;
    studentName: string;
    isBooking?: boolean;
  },
): string {
  const strings = getEmailStrings(language, EMAIL_TEMPLATE_NAMES.ENROLMENT_CONFIRMATION);
  const word = input.isBooking ? "booking" : "enrollment";
  const template = input.pendingWaiver
    ? input.showStudentRow
      ? str(strings[`${word}_reserved_for_student`])
      : str(strings[`${word}_reserved`])
    : input.showStudentRow
      ? str(strings[`${word}_confirmed_for_student`])
      : str(strings[`${word}_confirmed`]);

  // All four keys are bundled for en and he, so `template` is always set.
  // Class and child names are typed by people, in either script: each stays one block.
  return interpolateTemplate(template ?? "", {
    className: isolate(input.className),
    studentName: isolate(input.studentName),
  });
}

/** Render enrolment confirmation HTML without React (Deno-safe). */
export function renderEnrolmentConfirmationHtml(input: RenderEnrolmentConfirmationInput): string {
  const lang = languageOf(input.language);
  const variant: EnrolmentConfirmationVariant = !input.pendingWaiver
    ? "confirmed"
    : formDocumentForStudio(input.vertical, { healthDeclarations: input.healthDeclarations }) === "health_declaration"
      ? "pending_health_declaration"
      : "pending_waiver";
  const shell = ENROLMENT_CONFIRMATION_SHELLS[lang][variant];
  const strings = getEmailStrings(lang, EMAIL_TEMPLATE_NAMES.ENROLMENT_CONFIRMATION);
  const booking = input.isBooking === true;

  const html = applyEnrolmentConfirmationShell(shell, {
    schoolName: input.schoolName,
    recipientName: input.recipientName,
    studentName: input.studentName,
    showStudentRow: input.showStudentRow,
    headline: buildHeadline(lang, {
      pendingWaiver: input.pendingWaiver,
      showStudentRow: input.showStudentRow,
      className: input.className,
      studentName: input.studentName,
      isBooking: booking,
    }),
    detailsHeading: str(booking ? strings.booking_details_heading : strings.class_details_heading) ?? "",
    itemLabel: str(booking ? strings.booking_label : strings.class_label) ?? "",
    previewText: interpolateTemplate(str(booking ? strings.booking_preview : strings.preview) ?? "", {
      className: input.className,
    }),
    className: input.className,
    classDay: str(input.classDetails?.day),
    classTime: str(input.classDetails?.time),
    classStartDate: str(input.classDetails?.startDate),
    classTeacher: str(input.classDetails?.teacher),
    location: str(input.location),
    amountPaid: input.paymentSummary.amountFormatted,
    paidOn: input.paymentSummary.paidOnFormatted,
    paymentMethod: input.paymentSummary.paymentMethodLabel,
    signUrl: input.pendingWaiver ? input.signUrl : undefined,
    deadlineDate: input.pendingWaiver ? formatDeadline(input.deadlineDate, lang) : undefined,
    primaryColor: input.primaryColor,
    accentColor: input.accentColor,
  });
  const withSignIn = insertSignInBlock(html, {
    language: lang,
    signInUrl: input.signInUrl,
    primaryColor: input.primaryColor,
  });
  return applyEmailBrand(withOwnWords(withSignIn, lang, input.words), input.primaryColor, input.accentColor);
}

export function buildEnrolmentConfirmationSubject(
  language: Language,
  schoolName: string,
  isBooking = false,
): string {
  const strings = getEmailStrings(language, EMAIL_TEMPLATE_NAMES.ENROLMENT_CONFIRMATION);
  const own = isBooking ? strings.booking_subject : strings.subject;
  const subjectTemplate = typeof own === "string"
    ? own
    : "Your enrollment at {schoolName}";
  return interpolateTemplate(subjectTemplate, { schoolName });
}

