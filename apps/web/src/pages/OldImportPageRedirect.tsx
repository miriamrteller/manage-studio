import { Navigate, useLocation } from 'react-router-dom';
import { IMPORT_PAGE_PATH } from '@/lib/importPath';

/**
 * The Import page's old address (/admin/settings/import, until 27 Dec 2026) opens the page at its
 * own place, keeping ?kind= and anything else, so links studios already have keep working.
 */
export default function OldImportPageRedirect() {
  const { search, hash } = useLocation();
  return <Navigate to={{ pathname: IMPORT_PAGE_PATH, search, hash }} replace />;
}
