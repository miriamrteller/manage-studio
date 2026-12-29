/**
 * The payments list on a client's page (owner, 29 Dec 2026): the newest payment shows, the rest
 * open with one press. Money in comes first by its date; a payment that didn't go through, a
 * refund or one still waiting never takes the first place from money that was paid.
 */
export interface PaidRow {
  date: string | null;
  /** Money that came in (paid, or partly refunded since). */
  paidIn: boolean;
}

/** Pure: newest first, with the newest money in on top. */
export function newestPaymentFirst<T extends PaidRow>(rows: readonly T[]): T[] {
  const byDate = [...rows].sort((a, b) => (b.date ?? '').localeCompare(a.date ?? ''));
  const top = byDate.find((row) => row.paidIn);
  return top ? [top, ...byDate.filter((row) => row !== top)] : byDate;
}
