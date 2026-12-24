/**
 * Every "Import" button opens the import with what it is for already chosen (easy-to-find
 * audit, 24 Dec 2026). Today clients and past projects go to the client import and money to
 * the finance import; when the one import page lands, only this function changes.
 */
export type ImportKind = 'clients' | 'projects' | 'money';

export function importPath(kind: ImportKind): string {
  const page = kind === 'money' ? '/admin/finance/import' : '/admin/people/import';
  return `${page}?kind=${kind}`;
}
