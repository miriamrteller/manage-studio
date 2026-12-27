/**
 * Your columns in the Clients list (owner, 24 Dec 2026: "Choose columns" in lists, with search,
 * sort and export). Sorting puts clients with nothing in the column last, numbers sort as
 * numbers, and an export never hands a spreadsheet a formula from an imported cell.
 */
import { describe, expect, it } from 'vitest';
import { ownListCsv, safeCsvCell, sortByOwnValue } from '@/features/own-columns/ownListRows';
import { likeEscape } from '@/features/own-columns/ownColumnsService';

const people = [
  { id: 'a', name: 'Dana', email: 'dana@example.test' },
  { id: 'b', name: 'Noa', email: null },
  { id: 'c', name: 'Tal', email: 'tal@example.test' },
  { id: 'd', name: 'Avi', email: null },
];

describe('sorting the Clients list by an own column', () => {
  const values = new Map([
    ['a', '10'],
    ['b', '9'],
    ['c', ' '],
  ]);
  it('numbers as numbers, empty last both ways', () => {
    expect(sortByOwnValue(people, values, 'asc', 'en').map((p) => p.id)).toEqual(['b', 'a', 'd', 'c']);
    expect(sortByOwnValue(people, values, 'desc', 'en').map((p) => p.id)).toEqual(['a', 'b', 'd', 'c']);
  });
});

describe('exporting the Clients list', () => {
  it('has name, email and every own column, and keeps formulas as text', () => {
    const csv = ownListCsv(
      people.slice(0, 2),
      [{ id: 'x', name: 'Shoe size', hidden: false, private: false, teachers_can_see: false }],
      new Map([['x', new Map([['a', '=HYPERLINK("bad")'], ['b', '38, EU']])]]),
      { name: 'Name', email: 'Email' },
    );
    const lines = csv.replace(/^\uFEFF/, '').split('\r\n');
    expect(lines[0]).toBe('Name,Email,Shoe size');
    expect(lines[1]).toBe(`Dana,dana@example.test,"'=HYPERLINK(""bad"")"`);
    expect(lines[2]).toBe('Noa,,"38, EU"');
  });

  it('safe cells', () => {
    expect(safeCsvCell('-5')).toBe("'-5");
    expect(safeCsvCell('@x')).toBe("'@x");
    expect(safeCsvCell('plain')).toBe('plain');
  });
});

describe('searching own columns', () => {
  it('treats % and _ the studio types as letters', () => {
    expect(likeEscape('50%_off\\')).toBe('50\\%\\_off\\\\');
  });
});
