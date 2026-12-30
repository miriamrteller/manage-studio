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
import type { DateOrder } from '@/features/import/sheetDates';
import type { Cell } from '@/features/finance-admin/import/readSpreadsheet';

const T = 'tenant-1';
const TAB = { fileName: 'studio.xlsx', sheetName: 'Money in' };
const HEAD = ['Date', 'Amount', 'Name'];
const TODAY = '2026-12-30';
const read = (dateOrder: DateOrder, body: Cell[][], turned = false): BuildResult =>
  buildImportRows(
    [HEAD, ...body],
    0,
    { sheetKind: 'income', columns: guessColumns(HEAD), kindValues: {}, categoryChoices: {}, dateOrder, turnedColumns: new Set(turned ? [0] : []) },
    TODAY,
  );
const all = (b: BuildResult) => [...b.rows, ...b.waiting];
const saved = (...imports: Array<{ id: string; read: BuildResult; undone?: boolean; file?: string }>): SavedImports => ({
  batches: imports.map((i) => ({ id: i.id, file_name: i.file ?? 'studio.xlsx', sheet_name: 'Money in', undone_at: i.undone ? '2026-12-30T10:00:00Z' : null })),
  rows: imports.flatMap((i) => all(i.read).map((r) => ({ fingerprint: r.fingerprint, batchId: i.id, receipt: !!i.undone }))),
});
/** What goes in, as the server would take it: a fingerprint that is here already is skipped. */
const goesIn = (now: BuildResult, before: SavedImports) => {
  const found = findOtherWay(now.otherWay, before, TAB);
  const here = new Set(before.rows.map((r) => r.fingerprint));
  return all(withoutRows(now, found.leaveOut)).filter((r) => !here.has(r.fingerprint)).length;
};

/** `n` payments on days both orders can read, from `start`. */
const both = (n: number, start = 0): Cell[][] =>
  Array.from({ length: n }, (_, i) => {
    const day = ((i + start) % 11) + 1;
    return [`${String(day).padStart(2, '0')}/${String(day + 1).padStart(2, '0')}/2025`, 100 + i + start, `Client ${i + start}`];
  });
const late: Cell[][] = [['25/04/2026', 40, 'Client X']];

describe('a tab that is in already the other way round', () => {
  it('names the import to undo, and leaves its rows out until then', () => {
    const now = read('month', [...both(3), ...late]);
    const found = findOtherWay(now.otherWay, saved({ id: 'b1', read: read('day', [...both(3), ...late]) }), TAB);
    expect(found).toEqual({ batchIds: ['b1'], leaveOut: new Set(now.rows.slice(0, 3).map((r) => r.fingerprint)), withReceipt: 0 });
  });

  it('a tab imported twice as it grew: both imports are found, and nothing goes in twice', () => {
    const before = saved({ id: 'b1', read: read('day', both(100)) }, { id: 'b2', read: read('day', both(20, 100)) });
    const now = read('month', both(120));
    expect(findOtherWay(now.otherWay, before, TAB).batchIds).toEqual(['b1', 'b2']);
    expect(goesIn(now, before)).toBe(0);
    // One of them undone somewhere else: the other is still found.
    expect(goesIn(now, saved({ id: 'b2', read: read('day', both(20, 100)) }))).toBe(100);
  });

  it('new rows above the old ones, or many real dates beside them, hide nothing', () => {
    const before = saved({ id: 'b1', read: read('day', both(100)) });
    expect(goesIn(read('month', [...both(140, 500), ...both(100)]), before)).toBe(140);
    const real: Cell[][] = Array.from({ length: 40 }, (_, i) => ['2025-03-04', 900 + i, `Client R${i}`]);
    expect(goesIn(read('month', [...real, ...both(20)]), saved({ id: 'b1', read: read('day', [...real, ...both(20)]) }))).toBe(0);
  });

  it('dates turned back the first time and not the second are found too', () => {
    const kept: Cell[][] = [['2026-03-04', 10, 'Client A'], ['2026-07-05', 20, 'Client B'], ...late];
    expect(goesIn(read('day', kept), saved({ id: 'b1', read: read('day', kept, true) }))).toBe(0);
  });

  it('a renamed file is still the same tab', () => {
    const before = saved({ id: 'b1', read: read('day', both(20)), file: 'copy.xlsx' });
    expect(goesIn(read('month', both(20)), before)).toBe(0);
  });

  it('a row that waited because its date was after today is not added beside itself', () => {
    // 03/12 read month first is 12 March; read day first on 30 Nov it was still to come.
    const body: Cell[][] = [['31/12/2026', 10, 'Client A'], ['01/12/2027', 20, 'Client B']];
    const now = read('month', [['12/01/2027', 20, 'Client B']]);
    expect(now.waiting).toHaveLength(1);
    const march: Cell[][] = [['01/02/2027', 30, 'Client C']];
    expect(read('day', march).waiting).toHaveLength(1);
    expect(read('day', body).waiting).toHaveLength(2);
    const swap: Cell[][] = [['06/01/2027', 30, 'Client C'], ['12/11/2026', 30, 'Client D']];
    expect(goesIn(read('month', swap), saved({ id: 'b1', read: read('day', swap) }))).toBe(0);
  });

  it('identical rows are matched one for one, and two real days are two payments', () => {
    const twice: Cell[][] = [['03/04/2026', 10, 'Client A'], ['03/04/2026', 10, 'Client A']];
    const before = saved({ id: 'b1', read: read('day', twice) });
    expect(goesIn(read('month', twice), before)).toBe(0);
    expect(goesIn(read('month', [...twice, twice[0]]), before)).toBe(1);
    expect(read('day', [['03/04/2026', 10, 'Client A'], ['04/03/2026', 10, 'Client A']]).otherWay.size).toBe(0);
    expect(read('day', [['05/05/2026', 10, 'Client A'], ['3 April 2026', 10, 'Client A'], ...late]).otherWay.size).toBe(0);
  });

  it('after the undo, only payments with a receipt stay out', () => {
    const before = saved({ id: 'b1', read: read('day', both(4)), undone: true });
    before.rows = before.rows.map((r, i) => ({ ...r, receipt: i === 0 }));
    const now = read('month', both(4));
    expect(findOtherWay(now.otherWay, before, TAB)).toEqual({ batchIds: [], leaveOut: new Set([now.rows[0].fingerprint]), withReceipt: 1 });
  });

  it('a payment that matches another sheet by chance is a payment of its own', () => {
    const monthly: Cell[][] = [['03/05/2026', 350, 'Client A']];
    const other = { id: 'b1', read: read('month', monthly), file: 'march.xlsx' };
    expect(goesIn(read('day', monthly), saved(other))).toBe(1);
    expect(goesIn(read('day', monthly), saved({ ...other, undone: true }))).toBe(1);
    const big = { id: 'b1', read: read('month', [...monthly, ...both(100, 10)]), file: 'studio.xlsx' };
    expect(goesIn(read('day', monthly), saved(big))).toBe(1);
  });

  it('leaves the rows out of the totals too', () => {
    const now = read('month', [...both(2), ...late]);
    const left = withoutRows(now, new Set(now.otherWay.values()));
    expect(left.totals.income).toEqual({ count: 1, minor: 4000 });
    expect(withoutRows(now, new Set())).toBe(now);
  });
});

describe('what the imports saved', () => {
  beforeEach(() => {
    db.fail = '';
    db.tables = {
      finance_import_batches: [{ id: 'b1', tenant_id: T, file_name: 'studio.xlsx', sheet_name: null, undone_at: null }],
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
      ],
    };
  });

  it('reads every row of this studio, past the first thousand, and no other studio', async () => {
    const { rows, batches } = await readSavedImports(T);
    expect(batches).toHaveLength(1);
    expect(rows).toHaveLength(1502);
    expect(rows[0]).toEqual({ fingerprint: 'i0', batchId: 'b1', receipt: true });
    expect(rows.slice(-2).map((r) => r.fingerprint)).toEqual(['e1', 'w1']);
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
