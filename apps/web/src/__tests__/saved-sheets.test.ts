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

const root = resolve(__dirname, '../../../..');
const migration = readFileSync(resolve(root, 'supabase/migrations/20261224111100_saved_import_sheets.sql'), 'utf8');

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

  it('is on the release list with words in English and Hebrew', () => {
    expect(RELEASES.some((r) => r.id === 'saved_sheets')).toBe(true);
    for (const lang of [en, he] as Record<string, any>[]) {
      expect(lang.whats_new.items.saved_sheets.title).toBeTruthy();
      expect(lang.whats_new.items.saved_sheets.body).toBeTruthy();
      expect(Object.keys(lang.saved_sheets).sort()).toEqual(Object.keys((en as any).saved_sheets).sort());
      expect(lang.saved_sheets.keep).toContain('{{days}}');
    }
  });
});
