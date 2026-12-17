import {
  applyWaiverReminderShell,
  fillWaiverReminderSubject,
  WAIVER_REMINDER_SHELLS,
  WAIVER_REMINDER_SUBJECTS,
  waiverReminderDocumentKind,
  type WaiverReminderLanguage,
} from "./waiver-reminder-email-shells/generated.ts";
import { applyEmailBrand } from "./email-brand.ts";
import { localeFor } from "./email-dist/format.js";

export interface RenderWaiverReminderInput {
  language: WaiverReminderLanguage;
  schoolName: string;
  /** tenants.skin: dance studios say health declaration, photographers say contract. */
  vertical?: string | null;
  recipientName: string;
  className: string;
  signUrl: string;
  /** ISO date; today when unset (as the React template did). */
  deadlineDate?: string;
  isUrgent: boolean;
  primaryColor: string;
  accentColor: string;
}

function formatDeadline(deadlineDate: string | undefined, language: WaiverReminderLanguage): string {
  const parsed = deadlineDate ? new Date(deadlineDate) : new Date();
  const d = Number.isNaN(parsed.getTime()) ? new Date() : parsed;
  return d.toLocaleDateString(localeFor(language), {
    weekday: "long",
    year: "numeric",
    month: "long",
    day: "numeric",
  });
}

/**
 * Render the "sign your form" reminder without React. React Email fails in the
 * Edge runtime (React and react-dom resolve to different versions there), so the
 * HTML is pre-rendered in Node by scripts/build-waiver-reminder-email-shells.mjs.
 */
export function renderWaiverReminderHtml(input: RenderWaiverReminderInput): { html: string; subject: string } {
  const language: WaiverReminderLanguage = input.language === "he" ? "he" : "en";
  const kind = waiverReminderDocumentKind(input.vertical);
  const urgency = input.isUrgent ? "urgent" : "normal";
  const shell = WAIVER_REMINDER_SHELLS[language][kind][urgency];

  const html = applyEmailBrand(
    applyWaiverReminderShell(shell, {
      schoolName: input.schoolName,
      recipientName: input.recipientName,
      className: input.className,
      signUrl: input.signUrl,
      deadlineDate: formatDeadline(input.deadlineDate, language),
      primaryColor: input.primaryColor,
      accentColor: input.accentColor,
    }),
    input.primaryColor,
    input.accentColor,
  );

  const subject = fillWaiverReminderSubject(WAIVER_REMINDER_SUBJECTS[language][kind][urgency], {
    className: input.className,
    schoolName: input.schoolName,
  });

  return { html, subject };
}
