/** What the database gives in one answer at most, whatever a query's own limit says. */
const PAGE = 1000;

/**
 * Every row of a list, page by page: one answer holds at most 1,000, and the oldest would be left
 * out without a word (owner, 29 Dec 2026: "when an old row can't work ..."). The query needs an
 * order that never ties, so end it with the id.
 */
export async function allPages<T>(page: (from: number, to: number) => PromiseLike<{ data: unknown; error: unknown }>): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await page(from, from + PAGE - 1);
    if (error) throw error;
    const rows = (data ?? []) as T[];
    out.push(...rows);
    if (rows.length < PAGE) return out;
  }
}
