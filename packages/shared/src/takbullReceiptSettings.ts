/**
 * "Your receipts" (owner, 24 Dec 2026): what a studio on Takbull can set for its receipts from
 * OpalSwift, through Takbull's UpdateDocumentSettings (https://api.takbull.co.il/ApiDocs, read
 * 24 Dec 2026). The one home of these rules, used by the Settings page and the Edge Function.
 *
 * Confirmed in the docs, with the studio's own keys ("Omit [ChildMid] to update the authenticated
 * merchant"):
 *  - Comments: "Default comments printed on documents." (the note, with "Powered by OpalSwift")
 *  - EmailFromDisplayName / EmaiSubjectMsg (Takbull's spelling) / EmailBodyMsg: the receipt email.
 *    The body may use [[customerName]] and [[documentType]].
 *  - EmailDocumentToMerchantAsCopy / MerchantEmailToSendCopy: a copy of every document.
 * Not possible through the API: the logo, the business details at the top. The page gives the
 * steps for those inside Takbull.
 *
 * Never overwrite a studio's own text without asking: `receiptTextsToAskAbout` lists the texts
 * the studio already has in Takbull that differ from ours, and the page asks which to keep.
 * Only what the studio saves is sent.
 */
import { OPALSWIFT_SITE_URL, poweredByWords } from './poweredBy.js';
import { LANGUAGES, type Language } from './i18n/languages.js';
import { wordingFor } from './i18n/email-wording.js';

export interface TakbullReceiptSettings {
  /** The note printed on every receipt. */
  note: string;
  senderName: string;
  subject: string;
  /** HTML is sanitised by Takbull; we send plain lines joined with <br>. */
  message: string;
  /** Send the studio a copy of every receipt. */
  copyToStudio: boolean;
  copyEmail: string;
}

/** The texts a studio may already have its own version of. */
export const RECEIPT_TEXT_FIELDS = ['note', 'senderName', 'subject', 'message'] as const;
export type ReceiptTextField = (typeof RECEIPT_TEXT_FIELDS)[number];

const TAKBULL_FIELD: Record<ReceiptTextField, string> = {
  note: 'Comments',
  senderName: 'EmailFromDisplayName',
  subject: 'EmaiSubjectMsg',
  message: 'EmailBodyMsg',
};

/** "Powered by OpalSwift · opalswift.com", in the studio's language. */
export function poweredByReceiptLine(language: Language): string {
  return `${poweredByWords(language).text} · ${OPALSWIFT_SITE_URL.replace(/^https:\/\//, '')}`;
}

/** The wording, in the email wording files (email-templates-<language>.json, takbull_receipt). */
function receiptWords(language: Language): Record<string, string> {
  const words = wordingFor(language, (wording) => wording.templates.takbull_receipt) ?? {};
  return Object.fromEntries(Object.entries(words).map(([k, v]) => [k, typeof v === 'string' ? v : '']));
}

function fill(text: string, studioName: string): string {
  return text.split('{{studioName}}').join(studioName);
}

/** Everything prefilled from what OpalSwift knows: the studio's name, language and email. */
export function defaultReceiptSettings(input: { studioName: string; language: Language; studioEmail?: string | null }): TakbullReceiptSettings {
  const words = receiptWords(input.language);
  const name = input.studioName.trim();
  const powered = poweredByReceiptLine(input.language);
  return {
    note: `${fill(words.note_thanks, name)}\n${powered}`,
    senderName: name,
    subject: fill(words.subject, name),
    message: [words.greeting, words.body, fill(words.sign_off, name), '', poweredByWords(input.language).text].join('\n'),
    copyToStudio: Boolean(input.studioEmail),
    copyEmail: input.studioEmail?.trim() ?? '',
  };
}

function field(raw: Record<string, unknown>, name: string): unknown {
  const key = Object.keys(raw).find((k) => k.toLowerCase() === name.toLowerCase());
  return key === undefined ? undefined : raw[key];
}

function text(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

/** Takbull's <br> and block tags back into lines, so the studio sees plain text. */
function htmlToLines(value: string): string {
  return value
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** What the studio has in Takbull now, from GetDocumentSettings (any letter case). */
export function readTakbullReceiptSettings(raw: Record<string, unknown> | null | undefined): TakbullReceiptSettings {
  const r = raw ?? {};
  return {
    note: text(field(r, TAKBULL_FIELD.note)).trim(),
    senderName: text(field(r, TAKBULL_FIELD.senderName)).trim(),
    subject: text(field(r, TAKBULL_FIELD.subject)).trim(),
    message: htmlToLines(text(field(r, TAKBULL_FIELD.message))),
    copyToStudio: field(r, 'EmailDocumentToMerchantAsCopy') === true,
    copyEmail: text(field(r, 'MerchantEmailToSendCopy')).trim(),
  };
}

/** The texts the studio already set in Takbull that differ from ours: ask before replacing them. */
export function receiptTextsToAskAbout(current: TakbullReceiptSettings, ours: TakbullReceiptSettings): ReceiptTextField[] {
  const same = (a: string, b: string) => a.replace(/\s+/g, ' ').trim() === b.replace(/\s+/g, ' ').trim();
  return RECEIPT_TEXT_FIELDS.filter((f) => current[f].trim() !== '' && !same(current[f], ours[f]));
}

/** Where the studio has its own text, the form starts with it until the studio picks ours. */
export function startingReceiptSettings(current: TakbullReceiptSettings, ours: TakbullReceiptSettings): TakbullReceiptSettings {
  const theirs = new Set(receiptTextsToAskAbout(current, ours));
  const pick = (f: ReceiptTextField) => (theirs.has(f) ? current[f] : ours[f]);
  return {
    note: pick('note'),
    senderName: pick('senderName'),
    subject: pick('subject'),
    message: pick('message'),
    copyToStudio: current.copyToStudio || ours.copyToStudio,
    copyEmail: current.copyEmail || ours.copyEmail,
  };
}

const LIMITS: Record<ReceiptTextField, number> = { note: 500, senderName: 80, subject: 150, message: 2000 };

function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * The Settings object for UpdateDocumentSettings, from what the studio saved. Null with a reason
 * when something can't be sent (too long, or a copy asked for without a valid email).
 */
export function buildTakbullReceiptUpdate(
  saved: TakbullReceiptSettings,
): { ok: true; settings: Record<string, unknown> } | { ok: false; reason: 'too_long' | 'copy_email' } {
  for (const f of RECEIPT_TEXT_FIELDS) {
    if (saved[f].length > LIMITS[f]) return { ok: false, reason: 'too_long' };
  }
  const copyEmail = saved.copyEmail.trim();
  if (saved.copyToStudio && !EMAIL_RE.test(copyEmail)) return { ok: false, reason: 'copy_email' };
  return {
    ok: true,
    settings: {
      Comments: saved.note.trim(),
      EmailFromDisplayName: saved.senderName.trim(),
      EmaiSubjectMsg: saved.subject.trim(),
      EmailBodyMsg: escapeHtml(receiptMessageForTakbull(saved.message.trim())).split('\n').join('<br>'),
      EmailDocumentToMerchantAsCopy: saved.copyToStudio,
      ...(saved.copyToStudio ? { MerchantEmailToSendCopy: copyEmail } : {}),
    },
  };
}

/**
 * Takbull's tags look like code, so the page shows friendly words instead and swaps them back
 * before saving. Each language's words are accepted on the way back, whatever the page language.
 */
function friendlyTags(language: Language): Record<string, string> {
  const words = receiptWords(language);
  return { '[[customerName]]': words.tag_customer_name, '[[documentType]]': words.tag_document_type };
}

export function receiptMessageForPage(message: string, language: Language): string {
  const tags = friendlyTags(language);
  return Object.entries(tags).reduce((m, [tag, word]) => m.split(tag).join(word), message);
}

export function receiptMessageForTakbull(message: string): string {
  return LANGUAGES.map((l) => friendlyTags(l.code)).reduce(
    (m, tags) => Object.entries(tags).reduce((acc, [tag, word]) => acc.split(word).join(tag), m),
    message,
  );
}

/** Takbull's own pages, for the steps only Takbull can do (logo, business details, design). */
export const TAKBULL_SIGN_IN_URL = 'https://auth.takbull.co.il/Account/Login';
