/**
 * Read every row of a list, however long. The database's API gives at most 1,000 rows at a time and
 * says nothing about the rest, so a long list is read page by page. A page that fails throws: half
 * a list is never taken for the whole one.
 */
export const READ_PAGE = 1000;
/** Values in one `.in(...)`, so a long list never makes an address too long for the API. */
const VALUES_PER_READ = 100;

type Page = PromiseLike<{ data: unknown; error: unknown }>;

/** `page` must sort by something unique (id), or a row could be missed between two pages. */
export async function readAll<T>(page: (from: number, to: number) => Page): Promise<T[]> {
  const all: T[] = [];
  for (let from = 0; ; from += READ_PAGE) {
    const { data, error } = await page(from, from + READ_PAGE - 1);
    if (error) throw error;
    const rows = (data ?? []) as T[];
    all.push(...rows);
    if (rows.length < READ_PAGE) return all;
  }
}

/** The same for rows that match any of `values`, asked for a hundred values at a time. */
export async function readAllFor<T>(
  values: readonly string[],
  page: (some: string[], from: number, to: number) => Page,
): Promise<T[]> {
  const all: T[] = [];
  for (let i = 0; i < values.length; i += VALUES_PER_READ) {
    const some = values.slice(i, i + VALUES_PER_READ);
    all.push(...await readAll<T>((from, to) => page(some, from, to)));
  }
  return all;
}
