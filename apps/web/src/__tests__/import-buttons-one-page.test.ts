/**
 * Magic import, step 5 (owner, 24 Dec 2026): once the Import page reaches a studio, every Import
 * button opens it with its kind chosen. The old import pages stay and keep working, and point to
 * the new page (never remove a place where something can be done, only add).
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it, expect } from 'vitest';
import { importPath, IMPORT_PAGE_PATH } from '@/lib/importPath';
import { RELEASES } from '@shared/releases';
import en from '@/i18n/en.json';
import he from '@/i18n/he.json';

const src = (f: string) => readFileSync(resolve(__dirname, '..', f), 'utf8');

describe('Import buttons and the Import page', () => {
  it('open the Import page with their kind once it has reached the studio', () => {
    expect(importPath('clients', true)).toBe(`${IMPORT_PAGE_PATH}?kind=clients`);
    expect(importPath('projects', true)).toBe(`${IMPORT_PAGE_PATH}?kind=projects`);
    expect(importPath('money', true)).toBe(`${IMPORT_PAGE_PATH}?kind=money`);
    expect(src('router.tsx')).toContain(`path: "${IMPORT_PAGE_PATH.slice(1)}"`);
  });

  it('every Import button follows the release', () => {
    for (const f of [
      'features/students/components/StudentsList.tsx',
      'features/jobs/components/JobsList.tsx',
      'features/finance-admin/components/PaymentsLog.tsx',
    ]) {
      expect(src(f)).toContain('useImportPath()');
    }
  });

  it('keeps the old pages, each pointing to the Import page', () => {
    for (const f of ['features/students/import/ClientImport.tsx', 'features/finance-admin/import/FinanceImport.tsx']) {
      expect(src(f)).toContain("t('import_page.use_one_page')");
    }
    expect(src('router.tsx')).toContain('path: "admin/people/import"');
    expect(src('router.tsx')).toContain('path: "admin/finance/import"');
  });

  it('is on the release list with notes in both languages', () => {
    expect(RELEASES.some((r) => r.id === 'magic_import' && !r.needsAction)).toBe(true);
    expect(en.whats_new.items.magic_import.title).toBeTruthy();
    expect(he.whats_new.items.magic_import.title).toBeTruthy();
  });
});
