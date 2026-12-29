import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  SAVED_SHEET_KEEP_DAYS,
  SAVED_SHEETS_BUCKET,
  savedSheetCutoff,
  savedSheetDeletesAt,
} from '@shared/savedSheets';
import { RELEASES } from '@shared/releases';
import en from '@/i18n/en.json';
import he from '@/i18n/he.json';
import { fileFingerprint } from '@/features/saved-sheets/savedSheetsService';
import { applySavedMapping, mappingOf } from '@/features/saved-sheets/useImportSheet';

const root = resolve(__dirname, '../../../..');
const migration = readFileSync(resolve(root, 'supabase/migrations/20261224153531_saved_import_sheets.sql'), 'utf8');

describe('saved sheets (owner, 24 Dec 2026)', () => {
  it('keeps a sheet 30 days after it was last used', () => {
    expect(SAVED_SHEET_KEEP_DAYS).toBe(30);
    expect(savedSheetDeletesAt('2026-12-01T10:00:00Z').toISOString()).toBe('2026-12-31T10:00:00.000Z');
    expect(savedSheetCutoff(new Date('2026-12-31T10:00:00Z')).toISOString()).toBe('2026-12-01T10:00:00.000Z');
  });

  it('fingerprints the same bytes the same way', async () => {
    const a = await fileFingerprint(new Blob(['name,phone\nA,1']));
    const b = await fileFingerprint(new Blob(['name,phone\nA,1']));
    const c = await fileFingerprint(new Blob(['name,phone\nA,2']));
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(a).toBe(b);
    expect(a).not.toBe(c);
  });

  it('keeps the files in a private bucket that only the studio admins can open', () => {
    expect(migration).toContain(`VALUES ('${SAVED_SHEETS_BUCKET}', '${SAVED_SHEETS_BUCKET}', false,`);
    const policies = migration.split('ON storage.objects FOR ').slice(1);
    expect(policies).toHaveLength(3);
    for (const p of policies) {
      expect(p).toContain(`bucket_id = '${SAVED_SHEETS_BUCKET}'`);
      expect(p).toContain('(storage.foldername(name))[1] = public.get_my_tenant_id()::text');
      expect(p).toContain('public.is_my_studio_admin()');
    }
  });

  it('deletes saved client sheets when a client is deleted', () => {
    expect(migration).toMatch(/BEFORE DELETE ON people[\s\S]*import_sheets_follow_client_delete/);
  });

  it('has its words in English and Hebrew', () => {
    for (const lang of [en, he] as Record<string, any>[]) {
      expect(Object.keys(lang.saved_sheets).sort()).toEqual(Object.keys((en as any).saved_sheets).sort());
      expect(lang.saved_sheets.keep).toContain('{{days}}');
    }
  });
});

describe('saved sheets on the import pages', () => {
  const read = (p: string) => readFileSync(resolve(root, p), 'utf8');
  const pages = {
    clients: read('apps/web/src/features/students/import/ClientImport.tsx'),
    money: read('apps/web/src/features/finance-admin/import/FinanceImport.tsx'),
  };

  const importPage = read('apps/web/src/features/import/MagicImport.tsx');

  // Bug (28 Dec 2026): the Import page kept a copy of each sheet but only the older pages listed them.
  it('the Import page keeps the file before reading it, says so, and lists every saved sheet', () => {
    // Saved right after the upload log starts and before the file is read (never blocks the upload).
    const handle = importPage.slice(importPage.indexOf('const handleFile'));
    expect(handle.indexOf("saveSheet(file, 'mixed')")).toBeGreaterThan(handle.indexOf('startUpload('));
    expect(handle.indexOf("saveSheet(file, 'mixed')")).toBeLessThan(handle.indexOf('readSpreadsheet('));
    expect(importPage).toContain('<SavedSheetsList');
    expect(importPage).toContain('<SavedSheetUploadNote');
  });

  it.each(Object.entries(pages))('%s: each tab records its import on the copy the Import page kept', (kind, src) => {
    expect(src).toContain(`useImportSheet('${kind}')`);
    const open = src.slice(src.indexOf('const openTab'));
    expect(open.indexOf('importSheet.openKept(')).toBeGreaterThan(open.indexOf('startUpload('));
    expect(open.indexOf('importSheet.openKept(')).toBeLessThan(open.indexOf('readSpreadsheet('));
    expect(src.match(/importSheet\.recordImport\(/g)?.length).toBeGreaterThanOrEqual(2);
  });

  it('is on the release list with words in English and Hebrew', () => {
    expect(RELEASES.some((r) => r.id === 'saved_sheets')).toBe(true);
    for (const lang of [en, he] as Record<string, any>[]) {
      expect(lang.whats_new.items.saved_sheets.title).toBeTruthy();
      expect(lang.whats_new.items.saved_sheets.body).toBeTruthy();
    }
  });
});

describe('Import again puts the columns back', () => {
  const cols = [
    { index: 0, header: 'Name', field: 'name' },
    { index: 1, header: 'Referred by', field: 'skip' },
    { index: 2, header: 'Notes', field: 'notes' },
  ];

  it('uses last time\'s choices, but today\'s guess for a column left out then', () => {
    const out = applySavedMapping(cols, { Name: 'name', 'Referred by': 'skip', Notes: 'phone' }, ['name', 'notes', 'phone', 'skip']);
    expect(out.map((c) => c.field)).toEqual(['name', 'skip', 'phone']);
  });

  it('never puts back a field the page no longer offers', () => {
    const out = applySavedMapping(cols, { Notes: 'gallery' }, ['name', 'notes', 'skip']);
    expect(out[2].field).toBe('notes');
  });

  it('saves the choices as header -> field', () => {
    expect(mappingOf(cols)).toEqual({ Name: 'name', 'Referred by': 'skip', Notes: 'notes' });
  });
});
