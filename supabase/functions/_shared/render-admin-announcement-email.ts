import { applyAdminAnnouncementShell, ADMIN_ANNOUNCEMENT_SHELLS } from "./admin-announcement-email-shells/generated.ts";
import { applyEmailBrand } from "./email-brand.ts";
import { languageOf, type Language } from "./email-dist/i18n/languages.js";

export interface RenderAdminAnnouncementInput {
  language: Language;
  schoolName: string;
  subject: string;
  body: string;
  primaryColor: string;
  accentColor: string;
}

/** Render admin announcement HTML without React (Deno-safe). */
export function renderAdminAnnouncementHtml(input: RenderAdminAnnouncementInput): string {
  const lang = languageOf(input.language);
  const shell = ADMIN_ANNOUNCEMENT_SHELLS[lang];
  return applyEmailBrand(applyAdminAnnouncementShell(shell, input), input.primaryColor, input.accentColor);
}
