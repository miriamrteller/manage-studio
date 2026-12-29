/**
 * Why a receipt wasn't made, in reasons the app can put into words (owner, 29 Dec 2026: "when an
 * old row can't work there needs to be a clear error/warning why"). The invoicing service's answer is
 * kept on document_queue.last_error; this turns it into one reason, the same for every service and
 * for receipts refused before today. What it can't tell stays 'unknown', shown with the answer itself.
 */
export const RECEIPT_PROBLEMS = [
  'email_missing',
  'email_wrong',
  'name_wrong',
  'business_number',
  'connection',
  'tax_authority',
  'currency',
  'not_supported',
  'no_client',
  'busy',
  'unknown',
] as const;
export type ReceiptProblem = (typeof RECEIPT_PROBLEMS)[number];

/** First match wins. Each line names the words our own code or the service writes (tests hold them together). */
const PATTERNS: ReadonlyArray<readonly [ReceiptProblem, RegExp]> = [
  ['email_missing', /requires the payer's email/i],
  ['email_wrong', /invalid email format/i],
  ['name_wrong', /maximum name length exceeded/i],
  ['business_number', /invalid businessID format/i],
  ['tax_authority', /not approved by the Tax Authority/i],
  ['currency', /Currency not in/i],
  ['no_client', /Payer person not found|missing person_id/i],
  ['not_supported', /standalone|not implemented yet|no credit-note API/i],
  [
    'connection',
    /credential|Bad client id|access token|API key or secret|Unauthorized|GI token 4\d\d|\bHTTP 40[13]\b|documents 40[13]\b/i,
  ],
  ['busy', /request failed|timed? ?out|HTTP 5\d\d|general error|(documents|token) (429|5\d\d)|already an active token|lookup failed/i],
];

/** Pure: the reason behind an invoicing service's answer. */
export function receiptProblemFrom(lastError: string | null | undefined): ReceiptProblem {
  const text = lastError ?? '';
  return PATTERNS.find(([, pattern]) => pattern.test(text))?.[0] ?? 'unknown';
}
