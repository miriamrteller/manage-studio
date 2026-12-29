/**
 * Upload log (owner, 24 Dec 2026: "we need a way to track any issue with uploads so we
 * can always find what was wrong and what the bug was").
 *
 * Guards: every step is kept in the browser first and sent later, a failed send never
 * throws or loses the record, nothing personal leaves the browser, unfinished uploads
 * become "given up", and both import pages record their uploads.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const rpc = vi.fn();
vi.mock('@/lib/supabase', () => ({ supabase: { rpc: (...args: unknown[]) => rpc(...args) } }));

import {
  GIVEN_UP_AFTER_MS,
  UPLOAD_LOG_STORAGE_KEY,
  __resetUploadLogForTests,
  describeError,
  fileTypeOf,
  flushUploadLog,
  startUpload,
  type UploadEntry,
} from '@/lib/uploadLog';
import { CLIENT_IMPORT_BATCH, ClientImportService } from '@/features/students/import/clientImportService';

function stored(): UploadEntry[] {
  return JSON.parse(localStorage.getItem(UPLOAD_LOG_STORAGE_KEY) ?? '[]') as UploadEntry[];
}

// Made-up test values only.
const sheet = { name: 'Testperson clients.xlsx', type: 'application/vnd.ms-excel', size: 20480 };

beforeEach(() => {
  localStorage.clear();
  rpc.mockReset();
  __resetUploadLogForTests();
});
afterEach(() => vi.useRealTimers());

describe('upload log', () => {
  it('records each step locally, with no file name and no personal data', () => {
    const a = startUpload('client_sheet', sheet);
    a.step('file_read', 'tabs: 2');
    a.set({ rows_total: 40 });
    a.leftOut([
      { row: 4, reason: 'no_name' },
      { row: 9, reason: 'Testperson' },
    ]);
    a.fail('save', new Error('duplicate key Key (email)=(someone@example.test) 050-000-0000'), 'Write to someone@example.test');

    const [e] = stored();
    expect(e.kind).toBe('client_sheet');
    expect(e.outcome).toBe('failed');
    expect(e.file_type).toBe('xlsx');
    expect(e.file_size_kb).toBe(20);
    expect(e.rows_total).toBe(40);
    expect(e.rows_left_out).toBe(2);
    expect(e.left_out).toEqual([
      { row: 4, reason: 'no_name' },
      { row: 9, reason: 'other' },
    ]);
    expect(e.steps.map((s) => s.step)).toEqual(['file_chosen', 'file_read', 'save']);
    expect(e.last_step).toBe('save');
    expect(JSON.stringify(e)).not.toMatch(/testperson|someone|example\.test|000-0000/i);
    expect(e.error_message).toBe('duplicate key Key (email)=([redacted]) [number]');
  });

  it('finishing with rows left out says so', () => {
    const a = startUpload('money_sheet', sheet);
    a.leftOut([{ row: 3, reason: 'no_amount' }]);
    a.finish({ rows_saved: 10, batch_id: '7c9e6679-7425-40de-944b-e07fc1f90ae7' });
    expect(stored()[0].outcome).toBe('done_with_rows_left_out');
    const b = startUpload('client_sheet', sheet);
    b.finish({ rows_saved: 5 });
    expect(stored().find((e) => e.id === b.id)?.outcome).toBe('done');
  });

  it('starting again marks the earlier unfinished upload of that kind as given up', () => {
    const first = startUpload('client_sheet', sheet);
    const other = startUpload('money_sheet', sheet);
    startUpload('client_sheet', sheet);
    const byId = new Map(stored().map((e) => [e.id, e]));
    expect(byId.get(first.id)?.outcome).toBe('given_up');
    expect(byId.get(other.id)?.outcome).toBe('in_progress');
  });

  it('sends what the server lacks and removes finished ones once sent', async () => {
    rpc.mockResolvedValue({ data: true, error: null });
    const a = startUpload('client_sheet', sheet);
    a.finish({ rows_saved: 3 });
    const b = startUpload('money_sheet', sheet);
    await flushUploadLog();
    expect(rpc).toHaveBeenCalledWith('log_upload', expect.objectContaining({ p_attempt_id: a.id }));
    const left = stored();
    expect(left.map((e) => e.id)).toEqual([b.id]);
    expect(left[0].sent).toBe(true);
    // The payload never carries local-only fields.
    const payload = rpc.mock.calls[0][1].p_entry as Record<string, unknown>;
    expect(payload).not.toHaveProperty('sent');
  });

  it('keeps everything when the send fails, and never throws', async () => {
    rpc.mockResolvedValue({ data: null, error: { message: 'Failed to fetch' } });
    const a = startUpload('client_sheet', sheet);
    a.fail('file_read', new Error('unreadable'), 'We could not read this file');
    await expect(flushUploadLog()).resolves.toBeUndefined();
    expect(stored()[0].sent).toBe(false);

    rpc.mockRejectedValue(new Error('offline'));
    await expect(flushUploadLog()).resolves.toBeUndefined();
    expect(stored()).toHaveLength(1);
  });

  it('when the full record cannot get through (a network filter), the short one still reaches us', async () => {
    rpc
      .mockResolvedValueOnce({ data: null, error: { message: 'TypeError: Failed to fetch' } })
      .mockResolvedValueOnce({ data: true, error: null });
    const a = startUpload('client_sheet', sheet);
    a.step('batch_1', 'clients: 40; did not get through', false);
    a.leftOut([{ row: 4, reason: 'not_sent' }]);
    a.fail('save', new Error('Failed to fetch'), 'Some words shown');
    await flushUploadLog();
    expect(rpc).toHaveBeenCalledTimes(2);
    const short = rpc.mock.calls[1][1].p_entry as UploadEntry;
    expect(short.outcome).toBe('failed');
    expect(short.left_out).toEqual([]);
    expect(short.steps.every((st) => st.note === undefined)).toBe(true);
    expect(short.steps.map((st) => st.step)).toContain('batch_1');
    expect(stored()).toHaveLength(0);
  });

  it('an upload left unfinished for 30 minutes is sent as given up', async () => {
    rpc.mockResolvedValue({ data: true, error: null });
    vi.useFakeTimers({ toFake: ['Date'] });
    const start = Date.parse('2026-12-24T10:00:00Z');
    vi.setSystemTime(new Date(start));
    startUpload('client_sheet', sheet).step('columns_matched', 'fields: name');
    vi.setSystemTime(new Date(start + GIVEN_UP_AFTER_MS + 1000));
    await flushUploadLog();
    const payload = rpc.mock.calls.at(-1)?.[1].p_entry as UploadEntry;
    expect(payload.outcome).toBe('given_up');
    expect(stored()).toHaveLength(0);
  });

  it('never throws when the browser storage is unavailable', () => {
    const spy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError');
    });
    expect(() => {
      const a = startUpload('client_sheet', sheet);
      a.step('file_read');
      a.fail('save', new Error('x'));
      a.finish();
    }).not.toThrow();
    spy.mockRestore();
  });

  it('helpers keep only safe facts', () => {
    expect(fileTypeOf({ name: 'Some Name.CSV' })).toBe('csv');
    expect(describeError({ message: 'call 050-000-0000', code: 'P0001' })).toEqual({
      message: 'call [number]',
      code: 'P0001',
    });
  });
});

describe('the client import records each batch', () => {
  const ok = (n: number) => ({ data: { batch_id: 'b', clients: n, students: 0, skipped: 0, shoots: 0, shoot_links: [] }, error: null });
  const dropped = { data: null, error: { message: 'TypeError: Failed to fetch' } };
  const clients = (n: number) =>
    Array.from({ length: n }, (_, i) => ({ name: `Client ${i}`, email: null, phone: null, rowNumbers: [i + 2] }));

  it('one step per batch, the retry when a connection drops, then smaller parts', async () => {
    rpc
      .mockResolvedValueOnce(ok(CLIENT_IMPORT_BATCH))
      .mockResolvedValueOnce(dropped)
      .mockResolvedValueOnce({ data: [], error: null })
      .mockResolvedValueOnce(dropped);
    const steps: Array<[string, boolean]> = [];
    await ClientImportService.importInBatches(
      { fileName: 'c.csv', sheetName: null, mapping: {}, clients: clients(CLIENT_IMPORT_BATCH + 3) },
      undefined,
      (step, _note, ok) => steps.push([step, ok]),
    ).catch(() => undefined);
    // Since 24 Dec 2026 a batch that still can't get through is sent in smaller parts (a
    // studio's internet filter blocked the full send), and each part is a step of its own.
    expect(steps.slice(0, 3)).toEqual([
      ['batch_1', true],
      ['batch_2', false],
      ['batch_2_retry', false],
    ]);
    expect(steps[3]?.[0]).toBe('batch_2a');
  });
});

describe('every photo and screenshot upload is recorded', () => {
  const read = (path: string) => readFileSync(resolve(__dirname, '..', '..', '..', '..', path), 'utf8');
  it('receipt photos (expense form)', () => {
    const src = read('apps/web/src/features/finance-admin/components/ExpenseForm.tsx');
    expect(src).toContain("startUpload('receipt_photo'");
    expect(src).toMatch(/\.fail\('save'/);
    expect(src).toMatch(/\.finish\(/);
  });
  it('gallery email photos', () => {
    const src = read('apps/web/src/features/jobs/hooks/useSendShootGallery.ts');
    expect(src).toContain("startUpload('gallery_email_photo'");
    expect(src).toMatch(/\.fail\('save'/);
  });
  it('payment screenshots, recorded by the server for every refusal and success', () => {
    for (const fn of ['client-pay-direct', 'client-photo-shop']) {
      const src = read(`supabase/functions/${fn}/index.ts`);
      for (const code of ['"proof_too_big"', '"proof_not_image"', '"server_error"', '"already_paid"', 'null, "finished"']) {
        expect(src, `${fn} records ${code}`).toContain(`logProof(${code}`);
      }
    }
  });
});

describe('every upload page records its uploads', () => {
  // A new upload screen must call startUpload(...) so its problems are never lost.
  const pages: Array<[string, string]> = [
    ['features/students/import/ClientImport.tsx', 'client_sheet'],
    ['features/finance-admin/import/FinanceImport.tsx', 'money_sheet'],
  ];
  for (const [file, kind] of pages) {
    it(`${file} records ${kind}`, () => {
      const src = readFileSync(resolve(__dirname, '..', file), 'utf8');
      expect(src).toContain(`startUpload('${kind}'`);
      expect(src).toMatch(/\.fail\('file_read'/);
      expect(src).toMatch(/\.fail\('save'/);
      expect(src).toMatch(/\.finish\(/);
    });
  }

  it('the Import page records reading the file; each tab records its own save', () => {
    const src = readFileSync(resolve(__dirname, '..', 'features/import/MagicImport.tsx'), 'utf8');
    expect(src).toContain(`startUpload('mixed_sheet'`);
    expect(src).toMatch(/\.fail\('file_read'/);
    const card = readFileSync(resolve(__dirname, '..', 'features/import/ImportFileCard.tsx'), 'utf8');
    expect(src).toContain('<ImportFileCard');
    expect(card).toContain('<ClientImport part=');
    expect(card).toContain('<FinanceImport part=');
  });
});
