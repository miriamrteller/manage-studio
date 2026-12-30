import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

import { buildImportRows, guessColumns, guessKindValue, normalise, type KindChoice } from '@/features/finance-admin/import/importRows';
import { buildClients, guessClientColumns, looksLikeEmail, phoneKey } from '@/features/students/import/clientImportRows';
import type { Cell } from '@/features/finance-admin/import/readSpreadsheet';

// Prevention for "money import stuck on a value" (24 Dec 2026, PR #847): a row with no date,
// a future date, no amount or an unknown type was dropped as a "problem", and no test checked
// that every row of a sheet ends somewhere. Owner rule: never block an upload, never get stuck
// on a value. This check covers the whole kind: every import builder, fed messy sheets, must
// account for each non-empty row as imported, waiting under Still to do, or left out only by
// the studio's own choice.

const SRC = resolve(__dirname, '..');

/** Every file that turns sheet rows into something to import, and the builder checked below. */
const BUILDERS: Record<string, string> = {
  'features/finance-admin/import/importRows.ts': 'buildImportRows',
  'features/students/import/clientImportRows.ts': 'buildClients',
};

function filesUnder(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === '__tests__' ? [] : filesUnder(path);
    return /\.tsx?$/.test(name) ? [path] : [];
  });
}

describe('every import builder is checked', () => {
  it('lists each function that builds import rows from a sheet', () => {
    const found = filesUnder(join(SRC, 'features'))
      .filter((f) => /export function build\w*\(\s*rows: Cell\[\]\[\]/.test(readFileSync(f, 'utf8')))
      .map((f) => relative(SRC, f).replace(/\\/g, '/'))
      .sort();
    // A new builder must be added to BUILDERS and to a check below.
    expect(found).toEqual(Object.keys(BUILDERS).sort());
  });
});

// A small seeded random, so every run checks the same messy sheets.
function random(seed: number) {
  let s = seed;
  return () => {
    s = (s * 1103515245 + 12345) % 2147483648;
    return s / 2147483648;
  };
}
const pick = <T,>(r: () => number, list: readonly T[]): T => list[Math.floor(r() * list.length)];

const DATES: Cell[] = ['', '07/03/2025', '2025-03-07', 'soon', '31/02/2025', '01/01/2099', 45000, 'n/a'];
const AMOUNTS: Cell[] = ['', '0', '120', '₪ 1,250.50', 'free', -40, 99.9, 'tbc'];
const TYPES: Cell[] = ['', 'Income', 'expense', 'הכנסה', 'Transfer', 'Refund', '???'];
const NAMES: Cell[] = ['', 'Client A', 'Client B', '  ', 'Supplier C'];
const NOTES: Cell[] = ['', 'note', 'x'];

function moneySheet(seed: number, rowsCount = 60): Cell[][] {
  const r = random(seed);
  const rows: Cell[][] = [['Date', 'Income or expense', 'Amount', 'Name', 'Notes']];
  for (let i = 0; i < rowsCount; i++) {
    rows.push([pick(r, DATES), pick(r, TYPES), pick(r, AMOUNTS), pick(r, NAMES), pick(r, NOTES)]);
  }
  return rows;
}

const nonEmpty = (row: Cell[]) => row.some((c) => String(c ?? '').trim() !== '');

describe('the money import keeps every row', () => {
  for (const seed of [1, 2, 3, 4, 5]) {
    it(`messy sheet ${seed}: imported + waiting + left out by choice = every row`, () => {
      const sheet = moneySheet(seed);
      const columns = guessColumns(sheet[0].map(String));
      // The studio's own "Leave out" for one word; every other word as guessed.
      const kindValues: Record<string, KindChoice> = {};
      for (const v of TYPES) kindValues[normalise(v)] = guessKindValue(String(v));
      kindValues[normalise('Refund')] = 'skip';
      const built = buildImportRows(sheet, 0, { sheetKind: 'mixed', columns, kindValues, categoryChoices: {}, dateOrder: 'day' }, '2026-12-24');

      const rows = sheet.slice(1).filter(nonEmpty);
      const leftByChoice = rows.filter((row) => normalise(row[1]) === normalise('Refund')).length;
      expect(built.rows.length + built.waiting.length + built.leftOut).toBe(rows.length);
      expect(built.leftOut).toBe(leftByChoice);
    });
  }

  for (const sheetKind of ['income', 'expenses', 'receipts'] as const) {
    it(`a ${sheetKind} sheet leaves nothing out by itself`, () => {
      const sheet = moneySheet(7).map((row) => [row[0], row[2], row[3], row[4]]);
      sheet[0] = ['Date', 'Amount', 'Name', 'Notes'];
      const built = buildImportRows(
        sheet,
        0,
        { sheetKind, columns: guessColumns(sheet[0].map(String)), kindValues: {}, categoryChoices: {}, dateOrder: 'day' },
        '2026-12-24',
      );
      expect(built.leftOut).toBe(0);
      expect(built.rows.length + built.waiting.length).toBe(sheet.slice(1).filter(nonEmpty).length);
    });
  }
});

const EMAILS: Cell[] = ['', 'a@example.test', 'b@example.test', 'not-an-email', 'a@example.test, c@example.test'];
const PHONES: Cell[] = ['', '050-000-0001', '+972 50 000 0002', '12'];
const STUDENTS: Cell[] = ['', 'Pupil A', 'Pupil B'];

function clientSheet(seed: number, rowsCount = 60): Cell[][] {
  const r = random(seed);
  const rows: Cell[][] = [['Name', 'Email', 'Phone', 'Student name', 'Notes']];
  for (let i = 0; i < rowsCount; i++) {
    rows.push([pick(r, NAMES), pick(r, EMAILS), pick(r, PHONES), pick(r, STUDENTS), pick(r, NOTES)]);
  }
  return rows;
}

describe('the client import keeps every row', () => {
  for (const families of [false, true]) {
    for (const seed of [11, 12, 13]) {
      it(`messy sheet ${seed}${families ? ' (families)' : ''}: each row is a client, or the same person again`, () => {
        const sheet = clientSheet(seed);
        const built = buildClients(sheet, 0, {
          columns: guessClientColumns(sheet[0].map(String), families),
          families,
          dateOrder: 'day',
          familyName: (n) => `${n} family`,
        });
        const kept = new Set(built.clients.flatMap((c) => c.rowNumbers));
        const repeats = new Set(built.problems.filter((p) => p.code === 'repeat').map((p) => p.rowNumber));
        const noName = built.problems.filter((p) => p.code === 'no_name').map((p) => p.rowNumber);

        sheet.slice(1).forEach((row, i) => {
          const rowNumber = i + 2;
          if (!nonEmpty(row)) return;
          if (kept.has(rowNumber) || repeats.has(rowNumber)) return;
          // Known gap, fixed by the Magic import page (step 2): a row with no name, email or
          // phone at all has no one to become. Nothing else may be left out.
          expect(noName).toContain(rowNumber);
          expect(String(row[0]).trim()).toBe('');
          expect(looksLikeEmail(String(row[1]).split(/[,;]/)[0].trim())).toBe(false);
          expect(phoneKey(String(row[2]))).toBe('');
        });
      });
    }
  }

  it('uses the phone as the name when that is all a row has', () => {
    const built = buildClients([['Name', 'Phone'], ['', '050-000-0003']], 0, {
      columns: guessClientColumns(['Name', 'Phone'], false),
      families: false,
      dateOrder: 'day',
      familyName: (n) => n,
    });
    expect(built.clients.map((c) => c.name)).toEqual(['050-000-0003']);
    expect(built.problems).toEqual([]);
  });
});
