import type { SavedSheet } from '@/features/saved-sheets/savedSheetsService';
import type { DateOrder } from './sheetDates';

/** How one tab's import stands, for the state at the end of its line. */
export type TabState =
  | { status: 'importing' }
  /** It stopped with an error, shown inside the tab. */
  | { status: 'stopped' }
  | {
      status: 'done';
      /** Rows (or clients) that came in now. */
      added: number;
      /** Rows that were already in OpalSwift. */
      already: number;
      /** Rows the studio's connection didn't let through: the tab stays open to say which. */
      notSent: number;
      /** The money import whose rows may still wait under Still to do. */
      batchId?: string;
    };

/** One tab of a chosen file, imported by FinanceImport or ClientImport inside its line on the Import page. */
export interface ImportPart {
  file: File;
  tabName: string;
  /** The copy the Import page kept of this file (its id), so every tab records on the same one. */
  keptSheet: Promise<string | null>;
  /** Set by Import again: how each tab's columns were matched last time. */
  saved?: SavedSheet;
  /** How the dates are written, as chosen on another tab of this file. This tab starts the same way. */
  dateOrder?: DateOrder;
  onDateOrder: (order: DateOrder) => void;
  /** The file has other tabs to import. */
  manyTabs: boolean;
  /** Told each time the import starts, stops or finishes; null once it was undone. */
  onState: (state: TabState | null) => void;
  /** "Skip this tab for now", and "Next tab" where the tab stays open after its import. */
  onNext: () => void;
}
