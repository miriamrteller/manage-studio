import { buildCsvContent } from '@/features/finance-admin/lib/financeAdminUtils';
import type { OwnColumn } from './ownColumnsService';

/**
 * Clients sorted by one of the studio's own columns: numbers as numbers, words in the studio's
 * language, and clients with nothing in it always last.
 */
export function sortByOwnValue<T extends { id: string; name: string }>(
  people: readonly T[],
  values: ReadonlyMap<string, string>,
  order: 'asc' | 'desc',
  locale: string,
): T[] {
  const collator = new Intl.Collator(locale, { numeric: true, sensitivity: 'base' });
  return [...people].sort((a, b) => {
    const va = values.get(a.id)?.trim() ?? '';
    const vb = values.get(b.id)?.trim() ?? '';
    if (!va || !vb) return va ? -1 : vb ? 1 : collator.compare(a.name, b.name);
    const c = collator.compare(va, vb);
    return (order === 'asc' ? c : -c) || collator.compare(a.name, b.name);
  });
}

/** A cell a spreadsheet would run as a formula (=, +, -, @) is kept as text. */
export function safeCsvCell(text: string): string {
  return /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
}

/** Export: the clients the list shows (every page), with their name, email and own columns. */
export function ownListCsv(
  people: readonly { id: string; name: string; email?: string | null }[],
  columns: readonly OwnColumn[],
  values: ReadonlyMap<string, ReadonlyMap<string, string>>,
  headers: { name: string; email: string },
): string {
  return buildCsvContent(
    [headers.name, headers.email, ...columns.map((c) => c.name)].map(safeCsvCell),
    people.map((p) =>
      [p.name, p.email ?? '', ...columns.map((c) => values.get(c.id)?.get(p.id) ?? '')].map(safeCsvCell),
    ),
  );
}
