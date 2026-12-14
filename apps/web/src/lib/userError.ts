/**
 * One place that turns any error into words a person can act on.
 *
 * Rules (owner, 14 Dec 2026): friendly, clear, short, and nothing the person can't use:
 * no server addresses, codes, table or function names, stack text or "failed after 3 retries".
 *
 * - Known situations (offline, signed out, no permission, already exists, busy) get a fixed,
 *   translated message.
 * - A message that reads like developer text gets the screen's own fallback message.
 * - Anything else was written for people (e.g. "This class is full") and is shown as it is.
 */
import { isNetworkError } from './networkError';

export type TranslateFn = (key: string) => string;

/** Fallback when a screen has no message of its own. */
export const DEFAULT_ERROR_KEY = 'errors.unexpected';

type Rule = { key: string; test: RegExp };

/** Situations the person can do something about, in the order they are checked. */
const KNOWN: Rule[] = [
  { key: 'errors.signed_out', test: /jwt expired|auth session missing|not authenticated|refresh token|session_not_found|invalid jwt/i },
  { key: 'errors.forbidden', test: /permission denied|row-level security|\b403\b/i },
  { key: 'errors.duplicate', test: /duplicate key|unique constraint/i },
  { key: 'errors.in_use', test: /foreign key|still referenced|is referenced/i },
  { key: 'errors.rate_limited_generic', test: /rate limit|too many requests|\b429\b/i },
  { key: 'errors.server_busy', test: /timed? ?out|timeout|service unavailable|bad gateway|gateway|\b50[0-4]\b|worker_limit|upstream/i },
];

/** Signs that a message was written for developers, not for people. */
const TECHNICAL: RegExp[] = [
  /failed after \d+ retries/i,
  /non-2xx|status code|edge function|functionshttperror|functionsrelayerror|functionsfetcherror/i,
  /\b(violates|constraint|relation|column|syntax|sqlstate|pgrst\d*|postgres|supabase|rpc|schema|payload|json|uuid|undefined|null|nan|typeerror|referenceerror|stack|cannot read|is not a function|object object)\b/i,
  /https?:\/\/|\.supabase\./i,
  /\b[a-z]+_[a-z0-9_]+\b/, // snake_case codes and table names: slug_taken, tenant_id
  /^[A-Z0-9_]{4,}$/, // bare codes: MOCK_PAYMENT_DECLINED
  /[{}<>[\]]|=>|::/,
  /^(unknown )?error$/i,
];

function messageOf(error: unknown): string {
  if (typeof error === 'string') return error;
  if (error && typeof error === 'object') {
    const m = (error as { message?: unknown }).message;
    if (typeof m === 'string') return m;
  }
  return '';
}

/** Text after "X failed after 3 retries: " (BaseService), so the real cause is judged. */
function innerMessage(message: string): string {
  const match = /failed after \d+ retries:\s*(.*)$/is.exec(message);
  return (match ? match[1] : message).trim();
}

/** True when the text reads like developer output rather than a sentence for a person. */
export function looksTechnical(message: string): boolean {
  return TECHNICAL.some((pattern) => pattern.test(message));
}

/**
 * The words to show for `error`. `fallbackKey` is the screen's own message for "that didn't
 * work" (e.g. 'pages.jobs.error_generic'); it is used whenever the cause can't help the person.
 */
export function friendlyError(error: unknown, t: TranslateFn, fallbackKey: string = DEFAULT_ERROR_KEY): string {
  const raw = messageOf(error).trim();
  const inner = innerMessage(raw);
  if (isNetworkError(error) || isNetworkError({ message: inner })) return t('errors.connection_failed');
  const known = KNOWN.find((rule) => rule.test.test(inner));
  if (known) return t(known.key);
  if (!inner || looksTechnical(inner) || inner !== raw) return t(fallbackKey);
  return inner;
}
