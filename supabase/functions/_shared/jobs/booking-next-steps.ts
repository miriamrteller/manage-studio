/**
 * Client booking flow after a quote is accepted: pay the deposit, and sign the
 * contract before or after (owner rule: nothing ever blocks payment), with no
 * waiting for the photographer in between.
 *
 *   accept-quote   → resolveQuoteNextSteps()  → { contractSignPath?, depositPayPath? }
 *   job-next-step  → resolveJobNextStep()     → pay the deposit, or go to the portal
 *
 * Pure decision logic with injected loaders, so the rules (and the token
 * checks) are unit-tested without a database: apps/web/src/__tests__/booking-next-steps.test.ts.
 */
import { contractLinkBlocker, type ContractLinkJob } from "./contract-sign-link.ts";
import { isCollectable } from "../email-dist/jobPaymentRequestState.js";
import { CLIENT_PORTAL_PATH } from "../email-dist/appPaths.js";
import type { JobNextStep } from "../email-dist/jobNextStep.js";

export function depositPayPath(publicToken: string): string {
  return `/pay/${encodeURIComponent(publicToken)}`;
}

/**
 * The deposit request created by accept_quote(): it inserts the deposit first,
 * and only when deposit_minor > 0, so it is payment_request_ids[0] then.
 */
export function depositRequestIdFromAcceptResult(result: {
  deposit_minor?: number | null;
  payment_request_ids?: unknown;
} | null | undefined): string | null {
  if (!result || !(typeof result.deposit_minor === "number" && result.deposit_minor > 0)) return null;
  const ids = Array.isArray(result.payment_request_ids) ? result.payment_request_ids : [];
  return typeof ids[0] === "string" ? ids[0] : null;
}

export interface NextStepRequest {
  id: string;
  engagement_id: string;
  status: string;
  public_token: string;
  amount_minor: number;
  currency: string;
}

/** The deposit, only when it belongs to this job and can still be paid. */
export function collectableDeposit(
  requests: NextStepRequest[],
  depositRequestId: string | null,
  engagementId: string,
): NextStepRequest | null {
  if (!depositRequestId) return null;
  const deposit = requests.find((r) => r.id === depositRequestId);
  if (!deposit || deposit.engagement_id !== engagementId) return null;
  return isCollectable(deposit.status) ? deposit : null;
}

// ---------------------------------------------------------------------------
// accept-quote
// ---------------------------------------------------------------------------

export interface QuoteNextStepsDeps {
  loadJob(engagementId: string): Promise<(ContractLinkJob & { clientEmail: string | null }) | null>;
  hasActiveTemplate(): Promise<boolean>;
  loadRequests(engagementId: string): Promise<NextStepRequest[]>;
  /** Mints a signing link for the job's own client email. */
  mintSignPath(engagementId: string, email: string): Promise<string>;
}

export interface QuoteNextSteps {
  contractSignPath?: string;
  depositPayPath?: string;
}

/**
 * Links for the client's next steps. Safe to call on every (replayed) accept:
 * it only reads and mints a fresh, equivalent token — no state changes.
 * The signing link is for the job's own client email, which get-waiver-engagement
 * always accepts as a recipient (token-recipient.ts), so no grant is recorded.
 */
export async function resolveQuoteNextSteps(
  deps: QuoteNextStepsDeps,
  result: { engagement_id?: string | null; deposit_minor?: number | null; payment_request_ids?: unknown },
): Promise<QuoteNextSteps> {
  const engagementId = result.engagement_id;
  if (!engagementId) return {};

  const [job, hasTemplate, requests] = await Promise.all([
    deps.loadJob(engagementId),
    deps.hasActiveTemplate(),
    deps.loadRequests(engagementId),
  ]);

  const steps: QuoteNextSteps = {};
  const email = job?.clientEmail?.trim().toLowerCase() ?? "";
  if (!contractLinkBlocker(job, hasTemplate) && email.includes("@")) {
    steps.contractSignPath = await deps.mintSignPath(engagementId, email);
  }
  const deposit = collectableDeposit(requests, depositRequestIdFromAcceptResult(result), engagementId);
  if (deposit) steps.depositPayPath = depositPayPath(deposit.public_token);
  return steps;
}

// ---------------------------------------------------------------------------
// job-next-step (after signing on /enrol/complete)
// ---------------------------------------------------------------------------

/**
 * At most this many sign-in links are made for one job in a day (#1317; the booking email's
 * own link counts too). Reopening an old signed link again and again then falls back to the
 * sign-in page.
 */
export const AFTER_SIGN_SIGN_INS_PER_DAY = 5;

/**
 * A sign-in is made only this soon after the signature was saved (#1317 second look): the
 * signing link lasts 14 days and can be forwarded, so it must not stay a way to sign in.
 */
export const AFTER_SIGN_WINDOW_MINUTES = 15;

/** The sign-in link made after signing lasts this long and opens once (client-login.ts). */
export const AFTER_SIGN_LINK_TTL_SECONDS = 10 * 60;

/** True only for a signature saved within AFTER_SIGN_WINDOW_MINUTES before `now`. */
export function justSigned(signedAt: string | null, now: number): boolean {
  if (!signedAt) return false;
  const at = Date.parse(signedAt);
  if (Number.isNaN(at) || at > now + 60_000) return false;
  return now - at <= AFTER_SIGN_WINDOW_MINUTES * 60_000;
}

export interface JobNextStepDeps {
  /** signedAt: when the job's signed contract was saved (waiver_evidence.created_at), or null. */
  loadJob(engagementId: string): Promise<{ personId: string; signedAt: string | null } | null>;
  allowedEmails(engagementId: string, personId: string): Promise<Set<string>>;
  /** accepted_result of the job's accepted quote, if any. */
  loadAcceptedQuoteResult(engagementId: string): Promise<{ deposit_minor?: number | null; payment_request_ids?: unknown } | null>;
  loadRequests(engagementId: string): Promise<NextStepRequest[]>;
  /**
   * A sign-in link for the client's own login at this studio, made from the verified signing
   * link (#1317), or null when none may be made (not a client login, sign-in off, the day's
   * limit reached, any failure). Called only after the contract is signed.
   */
  mintSignInPath(engagementId: string, email: string): Promise<string | null>;
}

export type JobNextStepResult =
  | ({ ok: true } & Extract<JobNextStep, { next: "pay_deposit" }>)
  | ({ ok: true; reason: "deposit_paid" | "no_deposit" } & Extract<JobNextStep, { next: "portal" }>)
  | { ok: false; status: 403 | 404; code: "token_mismatch" | "not_job" | "email_mismatch" };

/**
 * Where the client goes next from the signing link: the deposit, whether or not
 * the contract is signed yet (signing never blocks payment). Everything comes from
 * the verified WaiverToken: the requested engagement must be the token's own
 * (a token for another job is refused), and the pay link is looked up here,
 * never taken from the URL.
 */
export async function resolveJobNextStep(
  deps: JobNextStepDeps,
  input: { token: { eid: string; em: string }; requestedEngagementId: string; now?: number },
): Promise<JobNextStepResult> {
  const engagementId = input.token.eid;
  if (input.requestedEngagementId !== engagementId) return { ok: false, status: 403, code: "token_mismatch" };

  const job = await deps.loadJob(engagementId);
  // Not a job (e.g. a dance waiver engagement): there is no next step here.
  if (!job) return { ok: false, status: 404, code: "not_job" };

  const email = input.token.em.trim().toLowerCase();
  const allowed = await deps.allowedEmails(engagementId, job.personId);
  if (!email || !allowed.has(email)) return { ok: false, status: 403, code: "email_mismatch" };

  const [accepted, requests] = await Promise.all([
    deps.loadAcceptedQuoteResult(engagementId),
    deps.loadRequests(engagementId),
  ]);
  const depositId = depositRequestIdFromAcceptResult(accepted);
  const deposit = collectableDeposit(requests, depositId, engagementId);
  if (deposit) {
    return {
      ok: true,
      next: "pay_deposit",
      payPath: depositPayPath(deposit.public_token),
      amountMinor: deposit.amount_minor,
      currency: deposit.currency,
    };
  }
  const paid = requests.some(
    (r) => r.id === depositId && r.engagement_id === engagementId && (r.status === "paid" || r.status === "refunded_manual"),
  );
  const reason = paid ? "deposit_paid" as const : "no_deposit" as const;
  // The client came in on the signing link, with no session: open the portal signed in, the
  // same as "Go to my page" in the booking email. Only just after the contract was signed.
  const signInPath = justSigned(job.signedAt, input.now ?? Date.now())
    ? await deps.mintSignInPath(engagementId, email).catch(() => null)
    : null;
  return signInPath
    ? { ok: true, next: "portal", portalPath: CLIENT_PORTAL_PATH, signInPath, reason }
    : { ok: true, next: "portal", portalPath: CLIENT_PORTAL_PATH, reason };
}
