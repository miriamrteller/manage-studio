import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { prefilledEmail } from '@/features/finance-admin/import/importedReceipts';
import { CLIENT_LIST_KEYS } from '@/lib/clientLists';
import { queryKeys } from '@/lib/queryKeys';

// Bug (27 Dec 2026): after a client sheet was imported, the database linked old payments to
// the new clients, but "Send receipt" still showed no emails. The email came from a separate
// clients list that the import didn't refresh, so it still held the clients from before.

describe('receipt emails after a client import', () => {
  it('a linked payment shows its client\'s email even when the clients list is from before', () => {
    const row = { payer_email: null, person_id: 'p-new', person: { email: 'new@example.test' } };
    expect(prefilledEmail(row, [])).toBe('new@example.test');
  });

  // Changed 29 Dec 2026: the receipt goes to the linked client's email, so that is the one shown.
  it('the linked client\'s email comes first, and an unlinked row gets none but its own', () => {
    expect(prefilledEmail({ payer_email: 'own@example.test', person_id: 'p', person: { email: 'x@example.test' } }, [])).toBe('x@example.test');
    expect(prefilledEmail({ payer_email: 'own@example.test', person_id: null, person: null }, [])).toBe('own@example.test');
    expect(prefilledEmail({ payer_email: null, person_id: null, person: null }, [{ id: 'p', name: 'Orla Pemberly', email: 'x@example.test' }])).toBe('');
  });

  it('the payments list reads the linked client\'s email with each row', () => {
    const src = readFileSync(join(__dirname, '../features/finance-admin/import/importedReceipts.ts'), 'utf8');
    expect(src).toMatch(/person:people!imported_income_person_id_fkey\(email,/);
  });

  it('a client import refreshes the old payments and their clients list', () => {
    const src = readFileSync(join(__dirname, '../features/students/import/ClientImport.tsx'), 'utf8');
    expect(src).toMatch(/invalidateQueries\(\{ queryKey: queryKeys\.importedIncome\(\) \}\)/);
    // The clients list is refreshed with every other list of clients (refreshClientLists).
    expect(src).toMatch(/refreshClientLists\(queryClient\)/);
    expect(CLIENT_LIST_KEYS).toContain(queryKeys.importedIncomeClients);
  });
});
