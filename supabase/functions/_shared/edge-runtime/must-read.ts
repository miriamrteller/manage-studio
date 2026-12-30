/**
 * supabase-js answers a failed read with `{ data: null, error }` and never throws, so code that
 * takes only `data` can't tell "there is none" from "we couldn't look". Where that difference
 * decides money, access or consent, read through mustRead: it gives the row (or null when there
 * is none) and throws when the read failed.
 */
export class DatabaseFailedError extends Error {
  constructor(what: string, reason: string, verb: "read" | "save" = "read") {
    super(`Could not ${verb} ${what}: ${reason}`);
    this.name = "DatabaseFailedError";
  }
}

export function mustRead<T>(
  result: { data: T; error?: { message?: string; code?: string } | null },
  what: string,
): T {
  // PGRST116: .single() found no row (or several, which a unique rule should prevent). That is an
  // answer, not a failure.
  if (result.error && result.error.code !== "PGRST116") {
    throw new DatabaseFailedError(what, result.error.message || result.error.code || "no answer");
  }
  return result.data;
}

/** mustRead with one quick second try, for a read that nobody comes back to. */
export async function mustReadTwice<T>(
  read: () => PromiseLike<{ data: T; error: { message: string; code?: string } | null }>,
  what: string,
): Promise<T | null> {
  const first = await read();
  return mustRead(first.error && first.error.code !== "PGRST116" ? await read() : first, what);
}

/** Did this fail because the database didn't answer, here or further down (`cause`)? */
export function isDatabaseFailure(err: unknown): boolean {
  return err instanceof DatabaseFailedError || (err instanceof Error && err.cause instanceof DatabaseFailedError);
}
