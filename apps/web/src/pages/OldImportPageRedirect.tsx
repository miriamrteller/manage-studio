import { Navigate, useLocation } from 'react-router-dom';
import { IMPORT_PAGE_PATH } from '@/lib/importPath';

/**
 * The older import addresses open the one Import page, so links and bookmarks studios already
 * have keep working: /admin/settings/import (until 27 Dec 2026), /admin/finance/import and
 * /admin/people/import (until 28 Dec 2026). Anything in the address is kept; with nothing there,
 * `query` says which place it was, so the menu lights that one.
 */
export default function OldImportPageRedirect({ query }: { query: string }) {
  const { search, hash } = useLocation();
  return <Navigate to={{ pathname: IMPORT_PAGE_PATH, search: search || `?${query}`, hash }} replace />;
}
