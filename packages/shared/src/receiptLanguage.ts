import { type Language, parseLanguage } from './i18n/languages.js';

/** The studio's columns this rule reads. */
export const RECEIPT_LANGUAGE_COLUMNS = 'country, receipt_language';

/** A client as the screens read them: their own choice, and the parent's who holds their family account. */
export interface ReceiptLanguageClient {
  receipt_language?: unknown;
  account?: { holder?: { receipt_language?: unknown } | null } | null;
}

/** What a screen selects of a person (people) to know the language of their receipts. */
export const RECEIPT_LANGUAGE_CLIENT_COLUMNS =
  'receipt_language, account:accounts!fk_people_account(holder:people!accounts_person_id_fkey(receipt_language))';

/**
 * The choice made on this client's page. For a child that is the parent's, who holds the account: the
 * page saves it there, beside the parent's email, so one left on the child from before never decides.
 */
export function clientReceiptLanguageChoice(client: ReceiptLanguageClient | null | undefined): Language | null {
  return parseLanguage((client?.account?.holder ?? client)?.receipt_language) ?? null;
}

/**
 * Pure: the language a studio's receipts are made in. The one rule for every place that makes a
 * receipt: money recorded by hand, payments from an old system, card payments, monthly charges,
 * refunds, retries, the comment a receipt starts with and the studio's own copy.
 *
 * The client's choice (for a child, the parent's), then the studio's (Finance › Receipt settings), and with neither: Hebrew in
 * Israel (owner, 29 Dec 2026: "here professional thing is to do it in hebrew"), elsewhere English. Never from the studio's main language or the screen's (owner: "it takes the
 * language from the receipt setting, not the language setting"): only this function
 * decides (receipt-language.test.ts keeps it so). A comment the studio typed stays as typed, and
 * receipts already made never change.
 */
export function receiptLanguage(
  studio: { country?: unknown; receipt_language?: unknown } | null | undefined,
  client?: ReceiptLanguageClient | null,
): Language {
  const chosen = clientReceiptLanguageChoice(client) ?? parseLanguage(studio?.receipt_language);
  if (chosen) return chosen;
  return (studio?.country ?? 'IL') === 'IL' ? 'he' : 'en';
}

/** OpalSwift's own receipts, to the studios it charges: OpalSwift is in Israel. */
export const OPALSWIFT_RECEIPT_LANGUAGE: Language = receiptLanguage({ country: 'IL' });
