import { describe, it, expect } from 'vitest';
import { guessColumns, looksLikeClientList } from '@/features/finance-admin/import/importRows';
import { sortTabs } from '@/features/import/sortTabs';

// Bug (24 Dec 2026): a client list (names and emails) uploaded on Finance > Import stopped at
// "no date" on every row, with nothing the studio could do. It now goes on to the client import.
describe('a client list on the money import is never a dead end', () => {
  it('spots a sheet with names or emails and no dates or amounts', () => {
    expect(looksLikeClientList(guessColumns(['Name', 'Email', 'Where they came from']))).toBe(true);
    expect(looksLikeClientList(guessColumns(['שם', 'מייל']))).toBe(true);
  });
  it('leaves money sheets alone', () => {
    expect(looksLikeClientList(guessColumns(['Date', 'Amount', 'Name']))).toBe(false);
    expect(looksLikeClientList(guessColumns(['Name', 'Amount']))).toBe(false);
    expect(looksLikeClientList(guessColumns(['Notes']))).toBe(false);
  });
  // One Import page since 28 Dec 2026: the list goes to the client import by itself.
  it('goes to the client import, wherever the studio opened Import from', () => {
    const list = { name: 'Sheet1', rows: [['Name', 'Email'], ['Client A', 'a@example.test']] };
    expect(sortTabs([list])).toEqual([{ name: 'Sheet1', rows: 1, kind: 'clients' }]);
  });
});
