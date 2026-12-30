// @vitest-environment node
/**
 * Reading a tab again with the day and month the other way round never counts its money twice
 * (owner, 30 Dec 2026), and a read that fails is never taken for "nothing there".
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

type Row = Record<string, unknown>;
const db = vi.hoisted(() => ({ tables: {} as Record<string, Record<string, unknown>[]>, fail: '' }));

/** Enough of the query builder to filter and page made-up rows, 1,000 at a time like the real one. */
vi.mock('@/lib/supabase', () => ({
  supabase: {
    from: (table: string) => {
      let rows: Row[] = db.tables[table] ?? [];
      const q = {
        select: () => q,
        eq: (k: string, v: unknown) => ((rows = rows.filter((r) => r[k] === v)), q),
        in: (k: string, v: unknown[]) => ((rows = rows.filter((r) => v.includes(r[k]))), q),
        neq: (k: string, v: unknown) => ((rows = rows.filter((r) => r[k] !== v)), q),
        not: (k: string) => ((rows = rows.filter((r) => r[k] != null)), q),
        order: () => q,
        range: (from: number, to: number) =>
          Promise.resolve(
            db.fail === table ? { data: null, error: new Error('no connection'), count: null } : { data: rows.slice(from, Math.min(to + 1, from + 1000)), error: null, count: rows.length },
          ),
      };
      return q;
    },
  },
}));

import { findOtherWay, readSavedImports, withoutRows, type SavedImports } from '@/features/finance-admin/import/otherWay';
import { buildImportRows, guessColumns, type BuildResult } from '@/features/finance-admin/import/importRows';
import { readProjectDays } from '@/features/students/import/clientProjectDays';
import { datesForMapping, type DateOrder, type TabDates } from '@/features/import/sheetDates';
import type { Cell } from '@/features/finance-admin/import/readSpreadsheet';

const T = 'tenant-1';
const FILE = 'studio.xlsx';
const HEAD = ['Date', 'Amount', 'Name'];
const TODAY = '2026-12-30';
interface Tab {
  head: string[];
  body: Cell[][];
  dates: TabDates;
}
const as = (order: DateOrder, body: Cell[][], turnBack: string[] = [], head = HEAD): Tab => ({ head, body, dates: { order, turnBack } });
const read = ({ head, body, dates }: Tab, monthNames = true): BuildResult =>
  buildImportRows(
    [head, ...body],
    0,
    {
      sheetKind: 'income',
      columns: guessColumns(head),
      kindValues: {},
      categoryChoices: {},
      dateOrder: dates.order,
      turnedColumns: new Set(dates.turnBack.includes(head[0]) ? [0] : []),
      monthNames,
    },
    TODAY,
  );
const all = (b: BuildResult) => [...b.rows, ...b.waiting];

interface Before {
  id: string;
  tab: Tab;
  file?: string;
  /** From before imports said how they read dates. */
  legacy?: boolean;
  /** Undone, with this many payments kept for their receipts. */
  kept?: number;
}
const saved = (...imports: Before[]): SavedImports => {
  const rows: SavedImports['rows'] = [];
  for (const i of imports) {
    // As the server does: a row that is here already is skipped.
    const mine = all(read(i.tab, !i.legacy)).filter((r) => !rows.some((x) => x.fingerprint === r.fingerprint));
    rows.push(...mine.map((r, n) => ({ fingerprint: r.fingerprint, batchId: i.id, receipt: n < (i.kept ?? 0) })).filter((r) => i.kept === undefined || r.receipt));
  }
  return {
    batches: imports.map((i) => ({
      id: i.id,
      file_name: i.file ?? FILE,
      sheet_name: 'Money in',
      undone_at: i.kept === undefined ? null : '2026-12-30T10:00:00Z',
      mapping: i.legacy ? { Date: 'date' } : { Date: 'date', ...datesForMapping(i.tab.dates) },
    })),
    rows,
  };
};
const look = (now: Tab, before: SavedImports, fileName = FILE) =>
  findOtherWay(read(now), (then) => read({ ...now, dates: then }, then.monthNames), before, { fileName, dates: now.dates });
/** What goes in, as the server would take it: a fingerprint that is here already is skipped. */
const goesIn = (now: Tab, before: SavedImports, fileName = FILE) => {
  const here = new Set(before.rows.map((r) => r.fingerprint));
  return all(withoutRows(read(now), look(now, before, fileName).leaveOut)).filter((r) => !here.has(r.fingerprint)).length;
};

/** `n` payments on days both orders can read, from `start`. */
const both = (n: number, start = 0): Cell[][] =>
  Array.from({ length: n }, (_, i) => {
    const day = ((i + start) % 11) + 1;
    return [`${String(day).padStart(2, '0')}/${String(day + 1).padStart(2, '0')}/2025`, 100 + i + start, `Client ${i + start}`];
  });
/** The same payments on the mirrored days: 3 April becomes 4 March. */
const mirrored = (body: Cell[][]): Cell[][] => body.map(([d, ...rest]) => [String(d).replace(/^(..).(..)/, '$2/$1'), ...rest]);
const late: Cell[][] = [['25/04/2026', 40, 'Client X']];

describe('a tab that is in already the other way round', () => {
  it('names the import to undo, and leaves its rows out until then', () => {
    const now = as('month', [...both(3), ...late]);
    expect(look(now, saved({ id: 'b1', tab: as('day', [...both(3), ...late]) }))).toEqual({
      imports: [{ id: 'b1', fileName: FILE, sheetName: 'Money in', rows: 4, notInTab: 0, swapped: true }],
      leaveOut: new Set(read(now).rows.slice(0, 3).map((r) => r.fingerprint)),
      withReceipt: 0,
    });
  });

  it.each([
    ['day', 'day'],
    ['day', 'month'],
    ['month', 'day'],
    ['month', 'month'],
  ] as const)('an import before this release or after, read %s first and now %s first, never doubles', (then, now) => {
    const body = [...both(12), ...late];
    expect(goesIn(as(now, body), saved({ id: 'b1', tab: as(then, body) }))).toBe(0);
    if (then === 'day') expect(goesIn(as(now, body), saved({ id: 'b1', tab: as(then, body), legacy: true }))).toBe(0);
  });

  it('a tab imported twice as it grew: both imports are found, and nothing goes in twice', () => {
    const before = saved({ id: 'b1', tab: as('day', both(100)) }, { id: 'b2', tab: as('day', both(120)) });
    const now = as('month', both(120));
    expect(look(now, before).imports).toMatchObject([{ id: 'b1', rows: 100, notInTab: 0 }, { id: 'b2', rows: 20, notInTab: 0 }]);
    expect(goesIn(now, before)).toBe(0);
    // One of them undone somewhere else: the other is still found.
    expect(goesIn(now, saved({ id: 'b2', tab: as('day', both(20, 100)) }))).toBe(100);
  });

  it('new rows above the old ones, or many real dates beside them, hide nothing', () => {
    expect(goesIn(as('month', [...both(140, 500), ...both(100)]), saved({ id: 'b1', tab: as('day', both(100)) }))).toBe(140);
    const real: Cell[][] = Array.from({ length: 40 }, (_, i) => ['2025-03-04', 900 + i, `Client R${i}`]);
    expect(goesIn(as('month', [...real, ...both(20)]), saved({ id: 'b1', tab: as('day', [...real, ...both(20)]) }))).toBe(0);
    // One date that can be read both ways among nine hundred that can't.
    const far: Cell[][] = Array.from({ length: 900 }, (_, i) => [`${13 + (i % 15)}/01/2025`, 1 + i, `Client F${i}`]);
    expect(goesIn(as('month', [...far, ...both(90)]), saved({ id: 'b1', tab: as('day', [...far, ...both(90)]) }))).toBe(0);
  });

  it('dates turned back the first time and not the second are found too', () => {
    const kept: Cell[][] = [['2026-03-04', 10, 'Client A'], ['2026-07-05', 20, 'Client B'], ...late];
    expect(goesIn(as('day', kept), saved({ id: 'b1', tab: as('day', kept, ['Date']) }))).toBe(0);
    expect(goesIn(as('day', kept, ['Date']), saved({ id: 'b1', tab: as('day', kept) }))).toBe(0);
  });

  it('a renamed file is still the same tab', () => {
    expect(goesIn(as('month', both(20)), saved({ id: 'b1', tab: as('day', both(20)), file: 'copy.xlsx' }))).toBe(0);
  });

  it('part of a bigger import says how many rows an undo takes that this tab lacks', () => {
    const before = saved({ id: 'b1', tab: as('day', both(100)) });
    expect(look(as('month', both(30)), before).imports).toMatchObject([{ rows: 100, notInTab: 70 }]);
    expect(goesIn(as('month', both(30)), before)).toBe(0);
  });

  it('a rolling export with some old rows and many new ones: the old ones stay out', () => {
    const before = saved({ id: 'b1', tab: as('day', both(100)) });
    for (const [old, fresh] of [[60, 40], [40, 90], [10, 25]]) {
      expect(goesIn(as('month', [...both(old), ...both(fresh, 1000)]), before)).toBe(fresh);
    }
  });

  it('a waiting row that was filled in since is one row, not two', () => {
    const tab = as('day', both(10));
    const before = saved({ id: 'b1', tab });
    // Three of the ten waited and were filled in: the waiting row stays beside what it became.
    before.rows.push(...[1, 2, 3].map((n) => ({ fingerprint: `waited-${n}`, batchId: 'b1', receipt: false, filledIn: true })));
    expect(look(as('month', both(10)), before).imports).toMatchObject([{ rows: 10, notInTab: 0 }]);
  });

  it('dates old imports could not read are read as they were then', () => {
    const spaced: Cell[][] = [['13 / 04 / 2025', 10, 'Client A', 2025], ['\u200f03/04/2025', 20, 'Client B', 2025]];
    const now = as('day', spaced, [], [...HEAD, 'Year']);
    expect(read(now).rows.map((x) => x.date)).toEqual(['2025-04-13', '2025-04-03']);
    expect(read(now, false).rows.map((x) => x.date)).toEqual(['2025-01-01', '2025-01-01']);
    expect(goesIn(now, saved({ id: 'b1', tab: now, legacy: true }))).toBe(0);
  });

  it('a row that waited because its date was after today is not added beside itself', () => {
    const swap: Cell[][] = [['06/01/2027', 30, 'Client C'], ['12/11/2026', 30, 'Client D']];
    expect(read(as('month', swap)).waiting).toHaveLength(1);
    expect(goesIn(as('month', swap), saved({ id: 'b1', tab: as('day', swap) }))).toBe(0);
  });

  it('identical rows are matched one for one, however each of them writes its date', () => {
    const twice: Cell[][] = [['03/04/2026', 10, 'Client A'], ['03/04/2026', 10, 'Client A']];
    const before = saved({ id: 'b1', tab: as('day', twice) });
    expect(goesIn(as('month', twice), before)).toBe(0);
    expect(goesIn(as('month', [...twice, twice[0]]), before)).toBe(1);
    const mixed: Cell[][] = [['03/04/2026', 10, 'Client A'], ['2026-03-04', 10, 'Client A'], ['4 March 2026', 10, 'Client A'], ['04/03/2026', 10, 'Client A']];
    for (const [then, now] of [['day', 'month'], ['month', 'day']] as const) {
      expect(goesIn(as(now, mixed), saved({ id: 'b1', tab: as(then, mixed) }))).toBe(0);
    }
  });

  it('after the undo, only payments with a receipt stay out', () => {
    const now = as('month', both(4));
    const before = saved({ id: 'b1', tab: as('day', both(4)), kept: 2 });
    expect(look(now, before)).toEqual({ imports: [], leaveOut: new Set(read(now).rows.slice(0, 2).map((r) => r.fingerprint)), withReceipt: 2 });
    expect(goesIn(now, before)).toBe(2);
    expect(goesIn(now, saved({ id: 'b1', tab: as('day', both(4)), kept: 0 }))).toBe(4);
    // One receipt left, and the file downloaded a second time under another name.
    const one = saved({ id: 'b1', tab: as('day', both(4)), kept: 1 });
    expect(goesIn(now, one, 'studio (1).xlsx')).toBe(3);
    expect(look(now, one, 'studio (1).xlsx').withReceipt).toBe(1);
  });

  it('month names an old import could not read: found, and not called swapped', () => {
    const body: Cell[][] = [['3 April 2025', 10, 'Client A', 2025], ['4 May 2025', 20, 'Client B', 2025], ['25/04/2025', 30, 'Client C', 2025]];
    const now = as('day', body, [], [...HEAD, 'Year']);
    const before = saved({ id: 'b1', tab: now, legacy: true });
    expect(look(now, before).imports).toMatchObject([{ id: 'b1', swapped: false }]);
    expect(goesIn(now, before)).toBe(0);
  });

  it('leaves the rows out of the totals too', () => {
    const now = read(as('month', [...both(2), ...late]));
    const left = withoutRows(now, new Set(now.fingerprints.slice(0, 2)));
    expect(left.totals.income).toEqual({ count: 1, minor: 4000 });
    expect(withoutRows(now, new Set())).toBe(now);
  });
});

describe('a payment that only looks like an old one is a payment of its own', () => {
  it.each(['day', 'month'] as const)('new payments on the mirrored days all go in when the order stayed %s first', (order) => {
    for (const legacy of order === 'day' ? [true, false] : [false]) {
      for (const file of [FILE, 'march.xlsx']) {
        for (const n of [1, 2, 40]) {
          const before = saved({ id: 'b1', tab: as(order, both(n)), file, legacy });
          expect(goesIn(as(order, mirrored(both(n))), before)).toBe(n);
          expect(goesIn(as(order, [...both(n), ...mirrored(both(n))]), before)).toBe(n);
        }
      }
    }
  });

  it('one row alone in another file, or in a much bigger import, says too little', () => {
    const monthly: Cell[][] = [['03/05/2026', 350, 'Client A']];
    expect(goesIn(as('day', monthly), saved({ id: 'b1', tab: as('month', monthly), file: 'march.xlsx' }))).toBe(1);
    expect(goesIn(as('day', monthly), saved({ id: 'b1', tab: as('month', monthly), file: 'march.xlsx', kept: 1 }))).toBe(1);
    expect(goesIn(as('day', monthly), saved({ id: 'b1', tab: as('month', [...monthly, ...both(100, 10)]) }))).toBe(1);
    expect(goesIn(as('day', monthly), saved({ id: 'b1', tab: as('month', monthly) }))).toBe(0);
  });

  it('a few chance matches in a big unrelated sheet are not that sheet', () => {
    const before = saved({ id: 'b1', tab: as('month', both(100)), file: 'march.xlsx' });
    expect(goesIn(as('day', [...both(5), ...both(100, 700)]), before)).toBe(105);
  });
});

describe('what the imports saved', () => {
  beforeEach(() => {
    db.fail = '';
    db.tables = {
      finance_import_batches: [{ id: 'b1', tenant_id: T, file_name: 'studio.xlsx', sheet_name: null, undone_at: null, mapping: {} }],
      imported_income: [
        ...Array.from({ length: 1500 }, (_, i) => ({ tenant_id: T, fingerprint: `i${i}`, batch_id: 'b1', payment_id: i === 0 ? 'p1' : null })),
        { tenant_id: 'tenant-2', fingerprint: 'theirs', batch_id: 'x', payment_id: null },
      ],
      expenses: [
        { tenant_id: T, import_fingerprint: 'e1', import_batch_id: 'b1' },
        { tenant_id: T, import_fingerprint: null, import_batch_id: 'b1' },
      ],
      import_waiting_rows: [
        { tenant_id: T, fingerprint: 'w1', batch_id: 'b1', outcome: null },
        { tenant_id: T, fingerprint: 'w2', batch_id: 'b1', outcome: 'left_out' },
        { tenant_id: T, fingerprint: 'w3', batch_id: 'b1', outcome: 'income' },
      ],
    };
  });

  it('reads every row of this studio, past the first thousand, and no other studio', async () => {
    const { rows, batches } = await readSavedImports(T);
    expect(batches).toHaveLength(1);
    expect(rows).toHaveLength(1503);
    expect(rows[0]).toEqual({ fingerprint: 'i0', batchId: 'b1', receipt: true });
    expect(rows.slice(-3).map((r) => [r.fingerprint, r.filledIn])).toEqual([['e1', undefined], ['w1', false], ['w3', true]]);
  });

  it.each(['imported_income', 'expenses', 'import_waiting_rows', 'finance_import_batches'])('a failed read of %s stops, and is not "nothing there"', async (table) => {
    db.fail = table;
    await expect(readSavedImports(T)).rejects.toThrow('no connection');
  });
});

describe('the projects clients have already', () => {
  beforeEach(() => {
    db.fail = '';
    const project = (extra: Row): Row => ({ tenant_id: T, person_id: 'p1', status: 'active', booked_starts_at: '2026-03-04T08:00:00Z', offerings: { name: 'Album' }, ...extra });
    db.tables = {
      engagements: [
        project({}),
        project({ booked_starts_at: '2026-05-05T22:30:00Z' }),
        project({ booked_starts_at: null }),
        project({ status: 'cancelled', booked_starts_at: '2026-06-06T08:00:00Z' }),
        project({ person_id: 'p99' }),
        project({ tenant_id: 'tenant-2', booked_starts_at: '2026-07-07T08:00:00Z' }),
      ],
    };
  });

  it("are read on the studio's own day, for the clients asked about only", async () => {
    expect(await readProjectDays(T, ['p1'])).toEqual(new Map([['p1', new Set(['album|2026-03-04', 'album|2026-05-06'])]]));
    expect((await readProjectDays(T, Array.from({ length: 100 }, (_, i) => `p${i}`))).size).toBe(2);
  });

  it('a failed read stops', async () => {
    db.fail = 'engagements';
    await expect(readProjectDays(T, ['p1'])).rejects.toThrow('no connection');
  });
});
