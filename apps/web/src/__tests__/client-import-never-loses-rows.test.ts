import { describe, it, expect, vi, beforeEach } from 'vitest';

// Bug (24 Dec 2026): a studio's client sheet (name, email, phone) didn't go in. The whole sheet
// went in one request, so one dropped connection saved nothing and said little; a cell with two
// emails lost both; a row with an email but no name was left out.

const h = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock('@/lib/supabase', () => ({ supabase: { rpc: h.rpc } }));

import {
  CLIENT_IMPORT_BATCH,
  MAX_FAILED_SENDS,
  ClientImportService,
  ClientImportStoppedError,
  addBatchResult,
  withKnownClients,
} from '@/features/students/import/clientImportService';
import { buildClients, firstEmail, guessClientColumns } from '@/features/students/import/clientImportRows';

const client = (i: number) => ({ name: `Client ${i}`, email: null, phone: null, rowNumbers: [i + 2] });
const ok = (n: number) => ({ data: { batch_id: 'b', clients: n, students: 0, skipped: 0, shoots: 0, shoot_links: [] }, error: null });
const dropped = { data: null, error: { message: 'TypeError: Failed to fetch' } };
const args = (n: number) => ({ fileName: 'c.csv', sheetName: null, mapping: {}, clients: Array.from({ length: n }, (_, i) => client(i)) });

beforeEach(() => h.rpc.mockReset());

describe('the client import never loses rows', () => {
  it('saves a big sheet in batches and adds up the result', async () => {
    h.rpc.mockImplementation((...c: unknown[]) => Promise.resolve(ok(((c[1] as { p_clients?: unknown[] })?.p_clients ?? []).length)));
    const res = await ClientImportService.importInBatches(args(CLIENT_IMPORT_BATCH + 5));
    expect(h.rpc).toHaveBeenCalledTimes(2);
    expect(res.clients).toBe(CLIENT_IMPORT_BATCH + 5);
  });

  it('after a dropped connection checks who is already here, then sends once more without doubling anyone', async () => {
    h.rpc
      .mockResolvedValueOnce(dropped) // import_clients: reply lost (the rows may be saved)
      .mockResolvedValueOnce({ data: [{ index: 0, person_id: 'p0', name: 'Client 0', reason: 'name' }], error: null })
      .mockImplementationOnce((_fn: string, a: { p_clients: Array<{ person_id?: string }> }) => {
        expect(a.p_clients[0].person_id).toBe('p0'); // no email, still not added again
        expect(a.p_clients[1].person_id).toBeUndefined();
        return Promise.resolve(ok(1));
      });
    const res = await ClientImportService.importInBatches(args(2));
    expect(h.rpc.mock.calls.map((c) => c[0])).toEqual(['import_clients', 'client_import_matches', 'import_clients']);
    expect(res.clients).toBe(1);
  });

  it('when even the small check fails, the connection is down: says how far it got', async () => {
    h.rpc.mockImplementation((...c: unknown[]) => Promise.resolve(ok(((c[1] as { p_clients?: unknown[] })?.p_clients ?? []).length)));
    h.rpc.mockResolvedValueOnce(ok(CLIENT_IMPORT_BATCH)).mockResolvedValueOnce(dropped).mockResolvedValueOnce(dropped);
    const err = await ClientImportService.importInBatches(args(CLIENT_IMPORT_BATCH + 3)).catch((e) => e);
    expect(err).toBeInstanceOf(ClientImportStoppedError);
    expect(err.saved).toBe(CLIENT_IMPORT_BATCH);
    expect(err.firstRowNotSaved).toBe(CLIENT_IMPORT_BATCH + 2);
  });

  // 24 Dec 2026: a studio's internet filter let the small duplicate check through but never the
  // import. Whatever the filter blocks on, everything that can get through must be saved.
  const filtered = (blocks: (clients: Array<{ name: string }>) => boolean) =>
    h.rpc.mockImplementation((...c: unknown[]) => {
      if (c[0] === 'client_import_matches') return Promise.resolve({ data: [], error: null });
      const clients = (c[1] as { p_clients?: Array<{ name: string }> } | undefined)?.p_clients;
      if (!clients) return Promise.resolve(ok(0));
      return Promise.resolve(blocks(clients) ? dropped : ok(clients.length));
    });

  it('a filter that blocks big sends: smaller sends save every row', async () => {
    filtered((clients) => clients.length > 20);
    const res = await ClientImportService.importInBatches(args(CLIENT_IMPORT_BATCH + 30));
    expect(res.clients).toBe(CLIENT_IMPORT_BATCH + 30);
    expect(res.notSentRows).toBeUndefined();
    expect(h.rpc.mock.calls.length).toBeLessThan(60);
  });

  it('a filter that blocks one row\'s text: saves the rest and names that row, in few sends', async () => {
    filtered((clients) => clients.some((c) => c.name === 'Client 7'));
    const res = await ClientImportService.importInBatches(args(CLIENT_IMPORT_BATCH));
    expect(res.clients).toBe(CLIENT_IMPORT_BATCH - 1);
    expect(res.notSentRows).toEqual([9]);
    expect(h.rpc.mock.calls.length).toBeLessThan(40);
  });

  it('a filter that blocks every import: stops trying after a sensible number of sends and keeps the rows for later', async () => {
    filtered(() => true);
    const res = await ClientImportService.importInBatches(args(CLIENT_IMPORT_BATCH * 2));
    expect(res.clients).toBe(0);
    expect(res.notSentRows).toHaveLength(CLIENT_IMPORT_BATCH * 2);
    expect(h.rpc.mock.calls.filter((c) => c[0] === 'import_clients').length).toBeLessThanOrEqual(MAX_FAILED_SENDS);
  });

  it('moves shoot links to their place in the whole sheet', () => {
    const one = addBatchResult(null, { batch_id: 'a', clients: 1, students: 0, skipped: 0, shoot_links: [{ client: 0, shoot: 0, engagement_id: 'e1', has_gallery: false }] }, 0);
    const two = addBatchResult(one, { batch_id: 'b', clients: 1, students: 0, skipped: 0, shoot_links: [{ client: 0, shoot: 0, engagement_id: 'e2', has_gallery: false }] }, 200);
    expect(two.shoot_links?.map((l) => l.client)).toEqual([0, 200]);
    expect(two.clients).toBe(2);
  });

  it('keeps clients already matched as they were', () => {
    const list = [{ ...client(0), person_id: 'x' }, client(1)];
    expect(withKnownClients(list, [{ index: 0, person_id: 'y', name: '', reason: 'name' }])[0].person_id).toBe('x');
  });

  it('keeps the first email of a cell with two, and uses the email when the name is blank', () => {
    expect(firstEmail('a@example.test, b@example.test')).toBe('a@example.test');
    expect(firstEmail('a@example.test;b@example.test')).toBe('a@example.test');
    const headers = ['Name', 'Email', 'Phone'];
    const built = buildClients(
      [headers, ['Two', 'a@example.test, b@example.test', ''], ['', 'blank@example.test', '']],
      0,
      { columns: guessClientColumns(headers, false), families: false, dayFirst: true, familyName: (n) => n },
    );
    expect(built.clients.map((c) => [c.name, c.email])).toEqual([
      ['Two', 'a@example.test'],
      ['blank@example.test', 'blank@example.test'],
    ]);
    expect(built.leftOut).toBe(0);
  });
});
