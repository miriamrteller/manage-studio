/**
 * The one Import page (owner, 28 Dec 2026: "there are 2 import tabs in finance and no import in
 * settings"). Every Import button, tab and set-up step opens it, saying where the studio came
 * from, so the menu keeps that place lit: `?kind=` from Clients, Shoots and Finance, `?from=` from
 * Settings and the set-up checklist. The older client and money import pages forward here.
 */
export type ImportKind = 'clients' | 'projects' | 'money';

export const IMPORT_PAGE_PATH = '/admin/import';

/** Settings › Your data › Import sheets. */
export const IMPORT_FROM_SETTINGS_PATH = `${IMPORT_PAGE_PATH}?from=settings`;

/** The set-up checklist's "Bring in your clients and payments": the page then leads back to it. */
export const IMPORT_FROM_SETUP_PATH = `${IMPORT_PAGE_PATH}?from=setup`;

export function importPath(kind: ImportKind): string {
  return `${IMPORT_PAGE_PATH}?kind=${kind}`;
}
