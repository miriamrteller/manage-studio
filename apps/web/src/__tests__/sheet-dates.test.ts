// @vitest-environment node
/**
 * Dates in a studio's sheet (owner, 30 Dec 2026: "we're getting muddled with US vs Israeli dates").
 * Each date used to be guessed by itself, so a US sheet came in half right and half swapped with
 * nobody told. Now the tab has one order, day first unless the studio says otherwise, and what
 * doesn't fit is found so it can be asked about.
 */
import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { DATES_IN_MAPPING, datesForMapping, lookAtDates, readDate, readTabDates, turnedRound } from '@/features/import/sheetDates';
import { buildImportRows, guessColumns, type ImportSettings } from '@/features/finance-admin/import/importRows';
import { buildClients, guessClientColumns } from '@/features/students/import/clientImportRows';
import { mayBeSwapped, readTheOtherWay } from '@/features/students/import/useClientDatesIn';
import { toLookUp, withoutSwappedProjects } from '@/features/students/import/clientProjectDays';
import type { ClientImportBatch } from '@/features/students/import/clientImportService';
import type { Cell } from '@/features/finance-admin/import/readSpreadsheet';

const look = (cells: Cell[], order: 'day' | 'month' = 'day') => lookAtDates([['Date'], ...cells.map((c) => [c])], 0, [0], order);

describe('one date', () => {
  it.each([
    ['03/04/2026', '2026-04-03', '2026-03-04'],
    ['3.4.26', '2026-04-03', '2026-03-04'],
    ['3-4-2026', '2026-04-03', '2026-03-04'],
    ['03 / 04 / 2026', '2026-04-03', '2026-03-04'],
    ['\u200f03/04/2026\u200f', '2026-04-03', '2026-03-04'],
    ['03/04/2026 14:20', '2026-04-03', '2026-03-04'],
    ['03/04/98', '1998-04-03', '1998-03-04'],
  ])('%s follows the order of the tab', (text, day, month) => {
    expect(readDate(text)).toBe(day);
    expect(readDate(text, 'day')).toBe(day);
    expect(readDate(text, 'month')).toBe(month);
  });

  it.each([
    ['25/04/2026', '2026-04-25'],
    ['04/25/2026', '2026-04-25'],
    ['2026-03-04', '2026-03-04'],
    ['2026/3/4', '2026-03-04'],
    ['3 Apr 2026', '2026-04-03'],
    ['3-Apr-26', '2026-04-03'],
    ['3rd April 2026', '2026-04-03'],
    ['April 3, 2026', '2026-04-03'],
    ['Fri, 3 April 2026', '2026-04-03'],
    ['3 באפריל 2026', '2026-04-03'],
    ['3 אפריל 26', '2026-04-03'],
    ['יום שישי, 3 באפריל 2026', '2026-04-03'],
    [46115, '2026-04-03'],
  ])('%s is the same date in both orders', (cell, date) => {
    expect(readDate(cell as Cell, 'day')).toBe(date);
    expect(readDate(cell as Cell, 'month')).toBe(date);
  });

  it.each(['31/02/2026', '45/13/2026', '02/30/2026', '3 Foo 2026', '32 April 2026', 'soon', '', null, 12, '03/04', 'Flat 3 4 2026', '3 April 10:30', '3 April 10.30'])(
    '%s is not a date',
    (cell) => {
      expect(readDate(cell as Cell, 'day')).toBeNull();
      expect(readDate(cell as Cell, 'month')).toBeNull();
    },
  );

  it('turns back only dates the spreadsheet keeps as dates, and only when told to', () => {
    expect(readDate('2026-03-04', 'day', true)).toBe('2026-04-03');
    expect(readDate(46085, 'day', true)).toBe('2026-04-03');
    expect(readDate('2026-03-25', 'day', true)).toBe('2026-03-25');
    expect(readDate('03/04/2026', 'day', true)).toBe('2026-04-03');
    expect(turnedRound('2026-02-29')).toBeNull();
  });
});

describe('a whole tab', () => {
  it('shows one of its own dates, one that both orders can read when there is one', () => {
    expect(look(['25/04/2026', '03/04/2026']).example).toEqual({ text: '03/04/2026', date: '2026-04-03' });
    expect(look(['25/04/2026', '03/04/2026'], 'month').example).toEqual({ text: '03/04/2026', date: '2026-03-04' });
    expect(look(['25/04/2026']).example).toEqual({ text: '25/04/2026', date: '2026-04-25' });
  });

  it('counts the dates that only fit the other order', () => {
    const us = look(['03/04/2026', '04/25/2026', '05/30/2026']);
    expect(us.misfits).toEqual({ count: 2, text: '04/25/2026', date: '2026-04-25' });
    expect(look(['03/04/2026', '04/25/2026', '05/30/2026'], 'month').misfits).toBeNull();
    expect(look(['25/04/2026'], 'month').misfits?.count).toBe(1);
  });

  it('sees dates the spreadsheet turned round before the file got here', () => {
    // Typed 03/04, 25/04 and 07/05 into a spreadsheet set to US dates.
    const found = look(['2026-03-04', '25/04/2026', '2026-07-05']);
    expect(found.turned).toMatchObject({ count: 2, kept: '2026-03-04', typed: '2026-04-03' });
    expect([...(found.turned?.columns ?? [])]).toEqual([0]);
  });

  it.each([
    ['a real date after the 12th', ['2026-03-04', '2026-03-25', '25/04/2026']],
    ['a written date both orders can read', ['2026-03-04', '25/04/2026', '03/04/2026']],
    ['only real dates', ['2026-03-04', '2026-05-06']],
    ['only written dates', ['03/04/2026', '25/04/2026']],
    ['the same day and month', ['2026-04-04', '25/04/2026']],
  ])('never suspects a tab with %s', (_why, cells) => {
    expect(look(cells).turned).toBeNull();
  });

  it('a column the studio turned back stays turned back when the sheet grows', () => {
    const grown: Cell[][] = [['Date'], ['2026-03-04'], ['25/04/2026'], ['2026-12-25'], ['03/04/2026']];
    expect(lookAtDates(grown, 0, [0], 'day').turned).toBeNull();
    expect(lookAtDates(grown, 0, [0], 'day', new Set([0])).turned).toMatchObject({ count: 1, typed: '2026-04-03' });
  });

  it('has nothing to ask when the spreadsheet keeps real dates, or there are none', () => {
    expect(look(['2026-04-03', 46120])).toMatchObject({ example: null, misfits: null, turned: null, spreadsheetDate: '2026-04-03' });
    expect(look(['soon', null])).toMatchObject({ example: null, spreadsheetDate: null });
  });

  it('keeps the answers with the sheet, and never takes anything else for them', () => {
    expect(readTabDates({ order: 'month', turnBack: ['Date', 3] })).toEqual({ order: 'month', turnBack: ['Date'] });
    expect(readTabDates({ order: 'day' })).toEqual({ order: 'day', turnBack: [] });
    for (const bad of [null, undefined, 'month', {}, { order: 'year' }]) expect(readTabDates(bad)).toBeNull();
  });
});

const HEAD = ['Date', 'Amount', 'Name'];
const money = (body: Cell[][], extra: Partial<ImportSettings> = {}) =>
  buildImportRows(
    [HEAD, ...body],
    0,
    { sheetKind: 'income', columns: guessColumns(HEAD), kindValues: {}, categoryChoices: {}, dateOrder: 'day', ...extra },
    '2026-12-30',
  );

describe('both imports follow the tab', () => {
  it('money', () => {
    const body = [['03/04/2026', 100, 'Client A'], ['04/25/2026', 50, 'Client B']];
    expect(money(body).rows.map((r) => r.date)).toEqual(['2026-04-03', '2026-04-25']);
    expect(money(body, { dateOrder: 'month' }).rows.map((r) => r.date)).toEqual(['2026-03-04', '2026-04-25']);
    const kept = [['2026-03-04', 100, 'Client A'], ['25/04/2026', 50, 'Client B']];
    expect(money(kept, { turnedColumns: new Set([0]) }).rows.map((r) => r.date)).toEqual(['2026-04-03', '2026-04-25']);
  });

  it('a date that is none still waits for the studio, with the text of the sheet', () => {
    const built = money([['31/02/2026', 100, 'Client A']]);
    expect(built.rows).toHaveLength(0);
    expect(built.waiting[0].waiting).toMatchObject({ needs: ['date'], date_reason: 'no_date' });
    expect(built.waiting[0].waiting.cells[0].value).toBe('31/02/2026');
  });

  it('clients: birthdays', () => {
    const head = ['Name', 'Birthday'];
    const columns = guessClientColumns(head, false, false, false, false, false, undefined, true);
    const born = (dateOrder: 'day' | 'month') =>
      buildClients([head, ['Client A', '03/04/2015']], 0, { columns, families: false, dateOrder, familyName: (n) => n, today: '2026-12-30' }).clients[0].date_of_birth;
    expect(born('day')).toBe('2015-04-03');
    expect(born('month')).toBe('2015-03-04');
  });
});

describe('clients that came in the other way round', () => {
  it('finds the import of this very tab that read the dates the other way', () => {
    const batch = (id: string, extra: Partial<ClientImportBatch> = {}): ClientImportBatch => ({
      id, file_name: 'studio.xlsx', sheet_name: 'People', clients_count: 1, students_count: 0, skipped_count: 0, shoots_count: 0,
      created_at: '2026-12-01T10:00:00Z', undone_at: null, ...extra,
    });
    const tab = { fileName: 'studio.xlsx', sheetName: 'People' };
    const batches = [
      batch('old'),
      batch('undone', { undone_at: '2026-12-02T10:00:00Z' }),
      batch('month', { mapping: datesForMapping({ order: 'month', turnBack: [] }) }),
      batch('broken', { mapping: { [DATES_IN_MAPPING]: '{' } }),
      batch('elsewhere', { sheet_name: 'Others' }),
    ];
    expect(readTheOtherWay(batches, tab, { order: 'month', turnBack: [] }).map((b) => b.id)).toEqual(['old', 'broken']);
    expect(readTheOtherWay(batches, tab, { order: 'day', turnBack: [] }).map((b) => b.id)).toEqual(['month']);
    // A project on the mirrored day is only looked up if some import read dates another way.
    expect(mayBeSwapped([batch('old')], { order: 'day', turnBack: [] })).toBe(false);
    expect(mayBeSwapped([], { order: 'month', turnBack: [] })).toBe(false);
    expect(mayBeSwapped([batch('undone', { undone_at: '2026-12-02T10:00:00Z' })], { order: 'month', turnBack: [] })).toBe(true);
    expect(mayBeSwapped(undefined, { order: 'day', turnBack: [] })).toBe(true);
  });

  it('a project is not added beside itself with its day and month swapped, and is counted', () => {
    const client = (person_id: string | undefined, dates: Array<string | null>) => ({
      name: 'Client A', email: null, phone: null, rowNumbers: [2], person_id, shoots: dates.map((date) => ({ name: 'Album', date })),
    });
    const here = new Map([['p1', new Set(['album|2026-03-04', 'album|2026-06-05', 'album|2026-07-08'])]]);
    const both = withoutSwappedProjects(
      // Swapped twin here; new; no twin; twin here but on both days in the sheet (two); undated.
      [client('p1', ['2026-04-03', '2026-11-05', '2026-04-25', '2026-05-06', '2026-06-05', null]), client(undefined, ['2026-04-03']), client('p2', ['2026-04-03'])],
      here,
    );
    expect(both.clients[0].shoots.map((s) => s.date)).toEqual(['2026-11-05', '2026-04-25', '2026-05-06', '2026-06-05', null]);
    expect(both.clients[1].shoots).toHaveLength(1);
    expect(both.clients[2].shoots).toHaveLength(1);
    expect(both.swapped).toBe(1);
    expect(toLookUp([client('p1', ['2026-04-03']), client('p2', ['2026-04-25', null]), client(undefined, ['2026-04-03'])])).toEqual(['p1']);
  });
});

it('no import reads dates in a way of its own', () => {
  const SRC = join(__dirname, '..');
  const files = (dir: string): string[] =>
    readdirSync(dir).flatMap((f) => {
      const p = join(dir, f);
      return statSync(p).isDirectory() ? files(p) : /\.tsx?$/.test(f) ? [p] : [];
    });
  const own = ['features/import', 'features/finance-admin/import', 'features/students/import', 'features/saved-sheets']
    .flatMap((d) => files(join(SRC, d)))
    .filter((f) => !f.endsWith('sheetDates.ts'))
    .filter((f) => {
      const code = readFileSync(f, 'utf8');
      // Taking a date apart by its separators, or handing the sheet's text to Date (which reads it the US way).
      return /\[-\/\.\]|\[\/\.-\]|\[\.\/-\]|Date\.parse\(|new Date\((cell|value|text|raw|row)\b/.test(code) || /toLocaleDateString\(i18n\.language\)/.test(code);
    })
    .map((f) => relative(SRC, f));
  expect(own).toEqual([]);
});
