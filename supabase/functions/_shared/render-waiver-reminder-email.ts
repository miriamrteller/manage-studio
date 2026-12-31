import { applyWaiverReminderShell, fillWaiverReminderSubject, WAIVER_REMINDER_SHELLS, WAIVER_REMINDER_SUBJECTS } from "./waiver-reminder-email-shells/generated.ts";
import { formDocumentForStudio } from "./email-dist/legal/signed-template.js";
import { applyEmailBrand } from "./email-brand.ts";
import { localeFor } from "./email-dist/format.js";
import { languageOf, type Language } from "./email-dist/i18n/languages.js";
import { copy } from "./email-dist/i18n/copy.js";
import { standardEmailWords } from "./email-dist/leadShare.js";

export interface RenderWaiverReminderInput {
  language: Language;
  schoolName: string;
  /** tenants.skin; with healthDeclarations names the form (formDocumentForStudio). */
  vertical?: string | null;
  /** tenants.health_declaration: the studio's own Forms to sign setting (NULL: its skin's default). */
  healthDeclarations?: boolean | null;
  recipientName: string;
  className: string;
  signUrl: string;
  /** ISO date; today when unset (as the React template did). */
  deadlineDate?: string;
  isUrgent: boolean;
  primaryColor: string;
  accentColor: string;
}

function formatDeadline(deadlineDate: string | undefined, language: Language): string {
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
  const language: Language = languageOf(input.language);
  const kind = formDocumentForStudio(input.vertical, { healthDeclarations: input.healthDeclarations });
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

export type WaiverDocumentKind = "form" | "health_declaration" | "contract";

/**
 * The words of the FIRST email that asks a client to sign (#1319). It is drawn with the reminder
 * shell, whose own subject and opening say "A reminder", so a first send always takes these: a
 * subject that says what it is, and the studio's own words, else the standard words it sees in
 * Edit words (waiver_link, or contract_link for a contract). Real reminders (send-waiver-reminder)
 * keep the reminder words. waiver-first-send-guard.test.ts holds every sender to this.
 */
export function firstSendWaiverWords(input: {
  language: Language;
  /** The document; by default the studio's own (formDocumentForStudio). */
  kind?: WaiverDocumentKind;
  vertical?: string | null;
  healthDeclarations?: boolean | null;
  studio: string;
  item: string;
  ownMessage?: string | null;
}): { subject: string; message: string } {
  const language = languageOf(input.language);
  const kind = input.kind ?? formDocumentForStudio(input.vertical, { healthDeclarations: input.healthDeclarations });
  const wordsKey = kind === "contract" ? "contract_link" : "waiver_link";
  return {
    subject: copy(language, `lead_share.first_subject.${kind}`, { item: input.item }),
    message: input.ownMessage?.trim() || standardEmailWords(wordsKey, input.studio).message[language],
  };
}
