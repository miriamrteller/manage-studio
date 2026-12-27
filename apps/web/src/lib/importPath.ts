import { useCallback } from 'react';
import { useIsReleased } from '@/features/whats-new/useEarlyFeatures';

/**
 * Every "Import" button opens the import with what it is for already chosen (easy-to-find
 * audit, 24 Dec 2026). Clients and past projects go to the client import and money to the
 * finance import; once the Import page (release `magic_import`) reaches the studio, every
 * button opens that one page instead. The old pages stay and keep working (owner, 24 Dec 2026:
 * never remove a place where something can be done, only add).
 */
export type ImportKind = 'clients' | 'projects' | 'money';

/** The Import page: its own place, a tab of Clients and of Finance (owner, 27 Dec 2026). */
export const IMPORT_PAGE_PATH = '/admin/import';

export function importPath(kind: ImportKind, onePage = false): string {
  const page = onePage ? IMPORT_PAGE_PATH : kind === 'money' ? '/admin/finance/import' : '/admin/people/import';
  return `${page}?kind=${kind}`;
}

/** importPath for this studio: the Import page once it has reached them. */
export function useImportPath(): (kind: ImportKind) => string {
  const released = useIsReleased();
  const onePage = released('magic_import');
  return useCallback((kind: ImportKind) => importPath(kind, onePage), [onePage]);
}
