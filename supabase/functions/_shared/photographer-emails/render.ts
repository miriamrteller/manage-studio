/** Render a photographer automatic email from its pre-built shell (Deno-safe, no React). */
import { resolveStudioWords, type StudioWords, withStudioWords } from "../email-dist/config/studio-words.js";
import {
  applyPhotographerEmailShell,
  PHOTOGRAPHER_EMAIL_SHELLS,
  PHOTOGRAPHER_EMAIL_SUBJECTS,
  PHOTOGRAPHER_EMAIL_VARIANT_SHELLS,
  PHOTOGRAPHER_EMAIL_VARIANTS,
  PHOTOGRAPHER_WORDING_SHELLS,
  PHOTOGRAPHER_WORDING_SUBJECTS,
  PHOTOGRAPHER_WORDING_VARIANT_SHELLS,
  type PhotographerEmailKey,
} from "../photographer-email-shells/generated.ts";
import { applyEmailBrand } from "../email-brand.ts";
import {
  insertAfterParagraph,
  insertBeforeParagraph,
  isHttpLink,
  photoBlockHtml,
  replaceParagraphText,
  signatureHtml,
  signInBlockHtml,
} from "../sign-in-email-block.ts";
import { languageOf, type Language } from "../email-dist/i18n/languages.js";

/**
 * Emails that carry a sign-in button when signInUrl is set ("Go to my page"; gallery_ready: the
 * photo shop; shoot_reminder: "Change or cancel" in the appointment reminder, 23 Dec 2026;
 * contract_signed_client: the client's portal after signing, 31 Dec 2026).
 */
const SIGN_IN_EMAILS: readonly PhotographerEmailKey[] = ["booking_confirmed", "gallery_ready", "shoot_reminder", "contract_signed_client"];

/**
 * Puts the sign-in button above the email's closing line (the shells are pre-rendered).
 * The caller passes the wording (signInBody, signInCta, signInBefore = the closing line)
 * with the link, so this file stays free of the i18n bundle.
 */
function withSignInBlock(
  key: PhotographerEmailKey,
  html: string,
  variables: Record<string, string>,
  color: string,
): string {
  const { signInUrl, signInBody, signInCta, signInBefore } = variables;
  if (!SIGN_IN_EMAILS.includes(key) || !isHttpLink(signInUrl)) return html;
  if (!signInBody || !signInCta || !signInBefore) return html;
  return insertBeforeParagraph(html, signInBefore, signInBlockHtml({ body: signInBody, cta: signInCta, url: signInUrl, color }));
}

/**
 * The studio's own message in place of the standard body paragraph (Send gallery, owner
 * 22 Nov 2026). The caller passes the standard wording it replaces (customBodyReplaces),
 * so this file stays free of the i18n bundle. Plain text; escaped here.
 */
function withCustomBody(html: string, variables: Record<string, string>): string {
  const { customBody, customBodyReplaces } = variables;
  if (!customBody || !customBodyReplaces) return html;
  return replaceParagraphText(html, customBodyReplaces, customBody);
}

/**
 * The sign-off under the closing line (Send gallery, owner 22 Nov 2026): signOff
 * ("Sincerely,"), signatureName, and signatureAfter = the closing line's text.
 */
function withSignature(html: string, variables: Record<string, string>): string {
  const { signOff, signatureName, signatureAfter } = variables;
  if (!signOff || !signatureName || !signatureAfter) return html;
  return insertAfterParagraph(html, signatureAfter, signatureHtml({ signOff, name: signatureName }));
}

/**
 * The studio's photo under the main paragraph (Send gallery, owner 22 Nov 2026): photoUrl,
 * photoAlt, and photoAfter = the standard main paragraph it goes under. Runs before
 * withCustomBody, which then swaps that paragraph's words for hers.
 */
function withPhoto(html: string, variables: Record<string, string>): string {
  const { photoUrl, photoAlt, photoAfter } = variables;
  if (!isHttpLink(photoUrl) || !photoAfter) return html;
  return insertAfterParagraph(html, photoAfter, photoBlockHtml({ url: photoUrl, alt: photoAlt ?? "" }));
}

export const PHOTOGRAPHER_EMAIL_KEYS: readonly PhotographerEmailKey[] = [
  "quote_sent",
  "booking_confirmed",
  "shoot_reminder",
  "shoot_thank_you",
  "gallery_ready",
  "review_request",
  "shoot_cancelled",
  "contract_signed_client",
  "contract_signed_studio",
];

export function isPhotographerEmailKey(name: string): name is PhotographerEmailKey {
  return (PHOTOGRAPHER_EMAIL_KEYS as readonly string[]).includes(name);
}

export interface RenderPhotographerEmailInput {
  key: PhotographerEmailKey;
  language: Language;
  schoolName: string;
  primaryColor: string;
  accentColor: string;
  variables: Record<string, string>;
  /** The studio's skin: photographers keep their own wording (photos, gallery). */
  vertical?: string | null;
  /** What the studio calls its work (studioWordsOf); missing = its field's word. */
  studioWords?: StudioWords;
}

/**
 * Some emails have optional sections (booking_confirmed: sign / pay steps),
 * pre-rendered as separate shells. Picks the variant whose optional
 * variables are exactly the ones set; null → the base shell (none set).
 */
export function selectPhotographerEmailVariant(
  key: PhotographerEmailKey,
  variables: Record<string, string>,
): string | null {
  const variants = PHOTOGRAPHER_EMAIL_VARIANTS[key];
  if (!variants) return null;
  const optional = new Set(Object.values(variants).flat());
  const present = [...optional].filter((name) => Boolean(variables[name])).sort().join(",");
  if (!present) return null;
  for (const [variant, names] of Object.entries(variants)) {
    if ([...names].sort().join(",") === present) return variant;
  }
  return null;
}

export function renderPhotographerEmail(input: RenderPhotographerEmailInput): { html: string; subject: string } {
  const language: Language = languageOf(input.language);
  const variant = selectPhotographerEmailVariant(input.key, input.variables);
  const photographer = input.vertical === "photographer";
  const studioWords = input.studioWords ?? resolveStudioWords({}, input.vertical);
  const variantShells = photographer ? PHOTOGRAPHER_WORDING_VARIANT_SHELLS : PHOTOGRAPHER_EMAIL_VARIANT_SHELLS;
  const shells = photographer ? PHOTOGRAPHER_WORDING_SHELLS : PHOTOGRAPHER_EMAIL_SHELLS;
  const shell = (variant ? variantShells[input.key]?.[variant]?.[language] : undefined) ??
    shells[input.key]?.[language] ??
    PHOTOGRAPHER_EMAIL_SHELLS[input.key][language];
  const shellHtml = applyPhotographerEmailShell(withStudioWords(shell, studioWords, language), {
    schoolName: input.schoolName,
    primaryColor: input.primaryColor,
    accentColor: input.accentColor,
    variables: input.variables,
  });
  const html = applyEmailBrand(
    withSignInBlock(
      input.key,
      withSignature(
        withCustomBody(withPhoto(shellHtml, input.variables), input.variables),
        input.variables,
      ),
      input.variables,
      input.primaryColor,
    ),
    input.primaryColor,
    input.accentColor,
  );
  // Subjects interpolate {schoolName} and any template variable (e.g. {clientName}).
  const subjectTemplate = (photographer ? PHOTOGRAPHER_WORDING_SUBJECTS[input.key]?.[language] : undefined) ??
    PHOTOGRAPHER_EMAIL_SUBJECTS[input.key][language];
  let subject = withStudioWords(subjectTemplate, studioWords, language).split("{schoolName}").join(input.schoolName);
  for (const [name, value] of Object.entries(input.variables)) {
    subject = subject.split(`{${name}}`).join(value);
  }
  return { html, subject };
}
