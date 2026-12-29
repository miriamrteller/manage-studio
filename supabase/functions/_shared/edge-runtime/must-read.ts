/**
 * supabase-js answers a failed read with `{ data: null, error }` and never throws, so code that
 * takes only `data` can't tell "there is none" from "we couldn't look". Where that difference
 * decides money, access or consent, read through mustRead: it gives the row (or null when there
 * is none) and throws when the read failed.
 */
export class ReadFailedError extends Error {
  constructor(what: string, reason: string) {
    super(`Could not read ${what}: ${reason}`);
    this.name = "ReadFailedError";
  }
}

export function mustRead<T>(
  result: { data: T; error?: { message?: string; code?: string } | null },
  what: string,
): T {
  // PGRST116: .single() found no row. That is an answer, not a failure.
  if (result.error && result.error.code !== "PGRST116") {
    throw new ReadFailedError(what, result.error.message || result.error.code || "no answer");
  }
  return result.data;
}

/** Did this fail because we couldn't read something, here or further down (`cause`)? */
export function isReadFailure(err: unknown): boolean {
  return err instanceof ReadFailedError || (err instanceof Error && err.cause instanceof ReadFailedError);
}
