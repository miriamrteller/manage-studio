import { type Language, parseLanguage } from './i18n/languages.js';

/** The studio's columns this rule reads. */
export const RECEIPT_LANGUAGE_COLUMNS = 'country, receipt_language';

/**
 * Pure: the language a studio's receipts are made in. The one rule for every place that makes a
 * receipt: money recorded by hand, payments from an old system, card payments, monthly charges,
 * refunds, retries, the comment a receipt starts with and the studio's own copy.
 *
 * The client's own choice, then the studio's (Finance › Receipt settings), and with neither: Hebrew in
 * Israel (owner, 29 Dec 2026: "here professional thing is to do it in hebrew"), elsewhere English. Never from the studio's main language, the screen or the client (owner: "it
 * takes the language from the receipt setting, not the language setting"): only this function
 * decides (receipt-language.test.ts keeps it so). A comment the studio typed stays as typed, and
 * receipts already made never change.
 */
export function receiptLanguage(
  studio: { country?: unknown; receipt_language?: unknown } | null | undefined,
  client?: { receipt_language?: unknown } | null,
): Language {
  const chosen = parseLanguage(client?.receipt_language) ?? parseLanguage(studio?.receipt_language);
  if (chosen) return chosen;
  return (studio?.country ?? 'IL') === 'IL' ? 'he' : 'en';
}

/** OpalSwift's own receipts, to the studios it charges: OpalSwift is in Israel. */
export const OPALSWIFT_RECEIPT_LANGUAGE: Language = receiptLanguage({ country: 'IL' });
