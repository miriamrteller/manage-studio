/**
 * One Import page (owner, 24 and 28 Dec 2026: "there are 2 import tabs in finance"). Every Import
 * button opens it with its kind chosen, and no second import page or tab can come back.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it, expect } from 'vitest';
import { basePath, navigationConfig } from '@/components/Navigation/navigationConfig';
import { importPath, IMPORT_PAGE_PATH } from '@/lib/importPath';
import { RELEASES } from '@shared/releases';
import en from '@/i18n/en.json';
import he from '@/i18n/he.json';

const src = (f: string) => readFileSync(resolve(__dirname, '..', f), 'utf8');

describe('Import buttons and the Import page', () => {
  it('open the one Import page with their kind', () => {
    for (const kind of ['clients', 'projects', 'money'] as const) {
      expect(importPath(kind)).toBe(`${IMPORT_PAGE_PATH}?kind=${kind}`);
    }
    for (const f of [
      'features/students/components/StudentsList.tsx',
      'features/jobs/components/JobsList.tsx',
      'features/finance-admin/components/PaymentsLog.tsx',
    ]) {
      expect(src(f)).toMatch(/navigate\(importPath\('/);
    }
  });

  it('the router has one import page; every other import address forwards to it', () => {
    const routes = [...src('router.tsx').matchAll(/path: "(admin\/[^"]*\bimport)", element: (.*)$/gm)];
    expect(routes.map((r) => r[1]).sort()).toEqual([
      'admin/finance/import', 'admin/import', 'admin/people/import', 'admin/settings/import',
    ]);
    for (const [, path, element] of routes) {
      if (path === 'admin/import') expect(element).toContain('<ImportPage />');
      else expect(element, path).toContain('<OldImportPageRedirect ');
    }
  });

  it('no menu area has two import tabs at once, before or after the tidier menus', () => {
    for (const items of [navigationConfig.filter((i) => i.releaseId !== 'tidy_menus'), navigationConfig.filter((i) => i.retiredBy !== 'tidy_menus')]) {
      const imports = items.filter((i) => /import/.test(i.path));
      expect(imports.every((i) => basePath(i.path) === IMPORT_PAGE_PATH)).toBe(true);
      expect(imports.map((i) => i.area).sort()).toEqual(['finance', 'people', 'settings']);
    }
  });

  it('is on the release list with notes in both languages, for every studio at once', () => {
    for (const id of ['magic_import', 'import_one_place'] as const) {
      expect(RELEASES.some((r) => r.id === id && !r.needsAction && r.gated === false)).toBe(true);
      expect(en.whats_new.items[id].title).toBeTruthy();
      expect(he.whats_new.items[id].title).toBeTruthy();
    }
  });
});
