import { useMemo, useState } from 'react';
import type { Cell } from '@/features/finance-admin/import/readSpreadsheet';
import type { ImportPart } from './importPart';
import { DEFAULT_DATE_ORDER, lookAtDates, type DateOrder, type SheetDates, type TabDates } from './sheetDates';

export interface TabDatesState {
  order: DateOrder;
  /** The date columns whose spreadsheet dates are turned back. */
  turnedColumns: ReadonlySet<number>;
  /** The answers, as kept with the import. */
  answers: TabDates;
  found: SheetDates;
  /** Undefined until the studio says whether the spreadsheet turned dates round. */
  turnBack: boolean | undefined;
  /** Chosen here or on another tab of the file, so the others start the same way. */
  leads: boolean;
  setOrder: (order: DateOrder) => void;
  setTurnBack: (turnBack: boolean) => void;
  /** A tab was opened: last time's answers on Import again, or none yet. */
  start: (saved: TabDates | null) => void;
  /** The import begins: another tab's answer no longer changes this one. */
  settle: () => void;
}

/**
 * How one tab's dates are read. Until the studio answers for this tab it follows what they chose
 * for another tab of the same file, then what this tab had last time, and otherwise day first.
 */
export function useTabDates(
  sheet: { rows: Cell[][] } | null,
  headerRow: number,
  columns: ReadonlyArray<{ index: number; header: string }>,
  part: Pick<ImportPart, 'dateOrder' | 'onDateOrder'>,
): TabDatesState {
  const [chosen, setChosen] = useState<DateOrder | null>(null);
  /** Last time's order, on Import again. */
  const [before, setBefore] = useState<DateOrder | null>(null);
  /** Headings turned back. Kept whatever is added to the sheet later: the answer was the studio's. */
  const [turned, setTurned] = useState<string[] | undefined>(undefined);
  const order = chosen ?? part.dateOrder ?? before ?? DEFAULT_DATE_ORDER;
  const cols = JSON.stringify(columns.map((c) => [c.index, c.header]));
  const { found, turnedColumns } = useMemo(() => {
    const list = JSON.parse(cols) as Array<[number, string]>;
    const back: ReadonlySet<number> = new Set(list.filter(([, header]) => turned?.includes(header)).map(([index]) => index));
    return { turnedColumns: back, found: lookAtDates(sheet?.rows ?? [], headerRow, list.map(([index]) => index), order, back) };
  }, [sheet, headerRow, cols, order, turned]);

  return {
    order,
    turnedColumns,
    answers: { order, turnBack: columns.filter((c) => turnedColumns.has(c.index)).map((c) => c.header) },
    found,
    turnBack: turned && turned.length > 0,
    leads: part.dateOrder === order,
    setOrder: (next) => {
      setChosen(next);
      part.onDateOrder(next);
    },
    setTurnBack: (yes) => setTurned(yes ? columns.filter((c) => found.turned?.columns.has(c.index)).map((c) => c.header) : []),
    start: (saved) => {
      setChosen(null);
      setBefore(saved?.order ?? null);
      setTurned(saved?.turnBack.length ? saved.turnBack : undefined);
    },
    settle: () => setChosen(order),
  };
}
