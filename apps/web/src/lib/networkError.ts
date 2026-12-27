/**
 * "Couldn't connect" errors: the request never reached the server (offline, flaky Wi-Fi,
 * a blocked or slow connection). Browsers word this differently, and newer Chrome adds the
 * server's address, e.g. "Failed to fetch (xyz.supabase.co)". None of that helps the person,
 * so callers show one friendly message instead, after a quiet automatic retry.
 */

const NETWORK_MESSAGE_PATTERNS = [
  /failed to fetch/i, // Chrome, Edge
  /networkerror when attempting to fetch/i, // Firefox
  /^load failed/i, // Safari
  /network request failed/i, // older Safari / React Native
  /network ?error/i,
  /the network connection was lost/i,
  /the internet connection appears to be offline/i,
];

/** True when an error (thrown, or returned by Supabase) means the request never got through. */
export function isNetworkError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const e = error as { name?: unknown; message?: unknown; status?: unknown };
  // supabase-js wraps a failed fetch in AuthRetryableFetchError with status 0. A 5xx answer
  // is also "retryable" but did reach the server, so it is not a network error here.
  if (e.name === 'AuthRetryableFetchError' && (e.status === 0 || e.status === undefined)) return true;
  const message = typeof e.message === 'string' ? e.message : '';
  return NETWORK_MESSAGE_PATTERNS.some((pattern) => pattern.test(message));
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Waits between automatic tries: two quiet retries before the person sees anything. */
export const NETWORK_RETRY_DELAYS_MS = [1000, 2500];

/**
 * Runs a Supabase call that returns `{ error }` and tries again when it failed to connect.
 * Only connection failures are retried: the request never reached the server, so trying
 * again cannot send a second email or use a code twice.
 */
export async function retryOnNetworkError<T extends { error: unknown }>(
  call: () => Promise<T>,
  delays: readonly number[] = NETWORK_RETRY_DELAYS_MS,
): Promise<T> {
  let result: T;
  for (let attempt = 0; ; attempt += 1) {
    try {
      result = await call();
      if (!isNetworkError(result.error) || attempt >= delays.length) return result;
    } catch (error) {
      if (!isNetworkError(error) || attempt >= delays.length) throw error;
    }
    await sleep(delays[attempt]);
  }
}

/**
 * True when the answer came from something between the person and us, not from our server:
 * a web page (an internet filter's block page, a captive portal) or anything that isn't our
 * JSON. 24 Dec 2026: a studio's filter answered a save in 10 ms with a page that redirects to
 * its "safe page", while smaller requests on the same page got through.
 */
export function isBlockedByNetwork(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const message = String((error as { message?: unknown }).message ?? '').trim();
  return (
    /^<(!doctype|html|head|body|script)/i.test(message) ||
    /<html[\s>]/i.test(message) ||
    /Unexpected token '?<'?/i.test(message) ||
    /is not valid JSON/i.test(message)
  );
}

/** Didn't reach our server: a dropped connection, or blocked on the way. */
export function didNotReachUs(error: unknown): boolean {
  return isNetworkError(error) || isBlockedByNetwork(error);
}
