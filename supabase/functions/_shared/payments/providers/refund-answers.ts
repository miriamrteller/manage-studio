/**
 * What a provider's refund answer means: made, a clear "no" (nothing was given back), or unclear
 * (1 Jan 2027). Only a "no" that the provider's own docs confirm frees a refund's claim so it may
 * be asked again; anything else is unclear, the claim stays, and the studio checks. Tested in
 * apps/web/src/__tests__/refund-answers-clear.test.ts.
 */
import { RefundNotMadeError } from "../refund-errors.ts";
import { TakbullApiError } from "../takbull/client.ts";

/** Grow's refund call: no answer in this time is unclear. */
export const GROW_REFUND_TIMEOUT_MS = 20_000;
/** Grow's other calls (payment page, saved-card charge, approval, key check). */
export const GROW_TIMEOUT_MS = 20_000;

/**
 * Grow's own error page: https://developers.grow.business/reference/errors (read 1 Jan 2027). Only
 * the codes it describes as the refund itself being refused, so nothing was given back:
 *   105  the refund is more than the original amount
 *   115  not enough credit to make the refund
 *   130  no part refund of a payment made today
 *   190  the refund is more than the amount charged
 *   207  no part refund before the payment has been sent on
 *   215  the refund amount is not valid
 *   218  the refund is more than the payment
 * Not here on purpose: 10 and 107 ("refund failed", "an error while refunding", which don't say
 * nothing moved), 110 (sent for approval, so it may still happen) and 210 (already refunded). Those,
 * and any code the page doesn't clearly describe as refused, are unclear.
 */
export const GROW_REFUND_REFUSED_CODES: ReadonlySet<number> = new Set([105, 115, 130, 190, 207, 215, 218]);

/** Grow's answer (https://developers.grow.business/reference/response): status 1 success, 0 failure, err. */
export async function readGrowRefundAnswer(res: Response, providerPaymentRef: string): Promise<{ providerRefundRef: string }> {
  // An answer that can't be read throws as it is: unclear.
  const json = (await res.json()) as {
    status?: number;
    err?: { id?: number | string; message?: string } | string | null;
    data?: { refundId?: string | number };
  };
  if (res.ok && json.status === 1) {
    return { providerRefundRef: String(json.data?.refundId ?? `grow_ref_${providerPaymentRef}`) };
  }
  const err = typeof json.err === "object" && json.err ? json.err : null;
  const code = err ? Number(err.id) : NaN;
  const said = typeof err?.message === "string" && err.message ? `: ${err.message}` : "";
  // Grow's own words, so the Refund window can show them (e.g. no part refund on the same day).
  if (res.ok && json.status === 0 && GROW_REFUND_REFUSED_CODES.has(code)) {
    throw new RefundNotMadeError("grow", `Grow refused the refund${said}`);
  }
  throw new Error(`Grow refundTransaction failed${Number.isFinite(code) ? ` (${code})` : ""}${said}`);
}

/** Status 1 in GetTransaction's own answer (Takbull docs): approved, with nothing refunded. */
export const TAKBULL_TRANSACTION_APPROVED = 1;

/**
 * Takbull's docs don't say that a Refund answer other than internalCode 0 means nothing was given
 * back, so that alone is never a "no". It is one only when Takbull answered with its own code (no
 * HTTP error, no timeout), nothing had been given back before, and GetTransaction (docs:
 * statusCode 0 is an answer; status 1 approved, 3 partly refunded, 5 refunded) then says the
 * payment is still approved and untouched. Anything else, a failed GetTransaction included, is
 * unclear.
 */
export async function takbullRefundRefused(
  err: unknown,
  api: { getTransaction(ref: string): Promise<{ statusCode: number; status?: number }> },
  transactionInternalNumber: string,
  alreadyRefundedMinor: number,
): Promise<boolean> {
  if (!(err instanceof TakbullApiError)) return false;
  if (typeof err.details.code !== "number" || err.details.code === 0 || err.details.httpStatus !== undefined) return false;
  if (alreadyRefundedMinor !== 0) return false;
  try {
    const t = await api.getTransaction(transactionInternalNumber);
    return t.statusCode === 0 && t.status === TAKBULL_TRANSACTION_APPROVED;
  } catch {
    return false;
  }
}
