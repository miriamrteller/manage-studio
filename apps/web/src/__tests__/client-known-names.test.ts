/**
 * Follow-up to the 24 Dec 2026 import bug: a sheet row matched to a client by email or phone
 * keeps its fuller name as a known name (remember_client_names), so old payments link.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { knownNamePairs } from '@/features/students/import/clientImportService';
import type { ImportClient } from '@/features/students/import/clientImportRows';

const c = (name: string) => ({ name }) as unknown as ImportClient;

describe('client known names', () => {
  it('keeps sheet names for email and phone matches only', () => {
    const pairs = knownNamePairs([c('Sam Marlow'), c('Ron Thornby'), c('Dana'), c('  ')], [
      { index: 0, person_id: 'p1', name: 'Marlow', reason: 'email' },
      { index: 1, person_id: 'p2', name: 'Thornby', reason: 'phone' },
      { index: 2, person_id: 'p3', name: 'Dana', reason: 'name' },
      { index: 3, person_id: 'p4', name: 'X', reason: 'email' },
    ]);
    expect(pairs).toEqual([
      { person_id: 'p1', name: 'Sam Marlow' },
      { person_id: 'p2', name: 'Ron Thornby' },
    ]);
  });

  it('never stops the import and never renames the client', () => {
    const src = readFileSync(resolve(__dirname, '../features/students/import/ClientImport.tsx'), 'utf8');
    expect(src).toMatch(/rememberNames\([^;]*\)\.catch\(/s);
    const sql = readFileSync(
      resolve(__dirname, '../../../../supabase/migrations/20261224120000_client_known_names.sql'),
      'utf8',
    );
    expect(sql).not.toMatch(/UPDATE\s+people/i);
  });
});
