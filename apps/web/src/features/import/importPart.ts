import type { SavedSheet } from '@/features/saved-sheets/savedSheetsService';

/**
 * Which part of an import to show on the Import page. 'tab': one tab of the chosen file, with a
 * Next button when it is done. 'extras': what sits under the import (Still to do, receipts, past
 * imports with Undo), shown once.
 */
export type ImportPart =
  | {
      mode: 'tab';
      file: File;
      tabName: string;
      onDone: () => void;
      /** The copy the Import page kept of this file (its id), so every tab records on the same one. */
      keptSheet: Promise<string | null>;
      /** Set by Import again: how each tab's columns were matched last time. */
      saved?: SavedSheet;
    }
  | { mode: 'extras' };
