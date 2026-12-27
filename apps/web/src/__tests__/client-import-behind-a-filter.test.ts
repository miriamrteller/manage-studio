// @vitest-environment node
import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

// Bug (24 Dec 2026): a studio's internet filter answered the client save with its own page,
// while the duplicate check with the same names, emails and phones got through. This runs the
// real Supabase client and the real browser fetch against a local stand-in for that filter: it
// answers the filter's page to any request that carries the file name, tab name or a heading,
// and our server's answer to the rest. Made-up rows only.

const h = vi.hoisted(() => ({ url: '' }));
vi.mock('@/lib/supabase', async () => {
  const { createClient } = await import('@supabase/supabase-js');
  return { supabase: createClient(h.url, 'test-anon-key', { auth: { persistSession: false } }) };
});

const BLOCK_PAGE =
  '<html><head></head><body><script type="text/javascript">try{if(parent.document.location==document.location) window.location="https://safepage.example.test/";}catch(e){}</script></body></html>';
const SHEET_WORDS = ['Studio clients 2026.xlsx', 'Gallery list', 'Full name', 'Mobile'];

let server: Server;
const seen: Array<{ path: string; blocked: boolean }> = [];
const saved: unknown[] = [];

beforeAll(async () => {
  server = createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
      if (req.method === 'OPTIONS') return res.writeHead(200, cors).end();
      const path = req.url ?? '';
      const blocked = SHEET_WORDS.some((w) => body.includes(w));
      seen.push({ path, blocked });
      if (blocked) return res.writeHead(200, { ...cors, 'content-type': 'text/html' }).end(BLOCK_PAGE);
      const a = JSON.parse(body || '{}');
      const json = (v: unknown) => res.writeHead(200, { ...cors, 'content-type': 'application/json' }).end(JSON.stringify(v));
      if (path.endsWith('/rpc/client_import_matches')) return json([]);
      if (path.endsWith('/rpc/import_clients')) {
        saved.push(...a.p_clients);
        return json({ batch_id: `batch-${saved.length}`, clients: a.p_clients.length, students: 0, skipped: 0, shoots: 0, shoot_links: [] });
      }
      if (path.endsWith('/rpc/name_client_import_batch')) return json(a.p_batch_ids.length);
      return res.writeHead(404, cors).end();
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  h.url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => new Promise<void>((r) => server.close(() => r())));

describe('client import behind an internet filter (real client, real fetch)', () => {
  it('the stand-in answers like the real filter did: the error is its HTML page', async () => {
    const { supabase } = await import('@/lib/supabase');
    const { isBlockedByNetwork } = await import('@/lib/networkError');
    const { error } = await supabase.rpc('import_clients' as never, { p_file_name: SHEET_WORDS[0] } as never);
    expect(error?.message).toContain('safepage.example.test');
    expect(isBlockedByNetwork(error)).toBe(true);
    seen.length = 0;
  });

  it('saves every client first time: the save carries only the rows, like the check that gets through', async () => {
    const { ClientImportService } = await import('@/features/students/import/clientImportService');
    const clients = Array.from({ length: 57 }, (_, i) => ({
      name: `Client ${i + 1}`,
      email: `client${i + 1}@example.test`,
      phone: `050-000-${String(i).padStart(4, '0')}`,
      rowNumbers: [i + 3],
    }));
    const steps: string[] = [];
    await ClientImportService.matches(clients);
    const res = await ClientImportService.importInBatches(
      { fileName: SHEET_WORDS[0], sheetName: SHEET_WORDS[1], mapping: { [SHEET_WORDS[2]]: 'name', [SHEET_WORDS[3]]: 'phone' }, clients },
      undefined,
      (step, note, ok) => steps.push(`${step}: ${ok ? 'ok' : 'no'}: ${note}`),
    );
    expect(res.clients).toBe(57);
    expect(res.notSentRows).toBeUndefined();
    expect(saved).toHaveLength(57);
    expect(seen.filter((s) => s.path.endsWith('/rpc/import_clients'))).toEqual([{ path: '/rest/v1/rpc/import_clients', blocked: false }]);
    // Only the history label carried the file name, and the filter's page there loses nothing.
    expect(seen.filter((s) => s.blocked).map((s) => s.path)).toEqual(['/rest/v1/rpc/name_client_import_batch']);
    expect(steps.at(-1)).toMatch(/^file_name: no/);
  });
});
