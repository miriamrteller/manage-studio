/**
 * Which part of an import screen to show. 'page': the whole screen on its own page (today's
 * Clients and Money imports, kept as they are). 'tab': one tab of a file chosen on the Import
 * page, with a Next button when it is done. 'extras': only what sits under the import (Still to
 * do, receipts, past imports with Undo), shown once on the Import page.
 */
export type ImportPart =
  | { mode: 'page' }
  | { mode: 'tab'; file: File; tabName: string; onDone: () => void }
  | { mode: 'extras' };
