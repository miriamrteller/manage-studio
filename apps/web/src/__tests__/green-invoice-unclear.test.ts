/**
 * A Green Invoice document with no clear answer is never made again by the queue (1 Jan 2027,
 * prevention after the refund fixes). The call had no time limit, and a lost connection or a
 * gateway time-out counted as "try again", which could number a second legal document (the
 * 29 Dec 2026 kind). Now it is outcomeUnknown: the studio checks once.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../../supabase/functions/_shared/invoicing/refresh-token.ts', () => ({
  refreshInvoicingToken: async () => 'token',
}));

import { GreenInvoiceProvider } from '../../../../supabase/functions/_shared/invoicing/providers/green-invoice';
import { InvoicingProviderError } from '../../../../supabase/functions/_shared/invoicing/types';

const input = {
  tenantId: 't1',
  paymentId: 'pay1',
  documentKind: 'sale',
  saleDocumentKind: 'receipt',
  payer: { name: 'A client', email: null },
  paymentMethod: 'cash',
  amountMinor: 4900,
  totalMinor: 4900,
  currency: 'ILS',
  lines: [{ description: 'Lesson', quantity: 1, unitPriceMinor: 4900 }],
  issuedAt: '2027-01-01T10:00:00Z',
  language: 'he',
} as never;
const issue = () => new GreenInvoiceProvider().issueDocument({} as never, input).catch((e) => e);

beforeEach(() => vi.stubGlobal('Deno', { env: { get: () => undefined } }));
afterEach(() => vi.unstubAllGlobals());

describe('a Green Invoice document', () => {
  for (const [what, fn] of [
    ['no answer in time', async () => { throw new DOMException('timed out', 'TimeoutError'); }],
    ['a lost connection', async () => { throw new TypeError('connection reset'); }],
    ['a gateway time-out', async () => new Response('', { status: 504 })],
    ["a success we can't read", async () => new Response('<html>', { status: 200 })],
  ] as const) {
    it(`${what}: the studio checks, never made again by itself`, async () => {
      vi.stubGlobal('fetch', vi.fn(fn as () => Promise<Response>));
      const err = await issue();
      expect(err).toBeInstanceOf(InvoicingProviderError);
      expect(err).toMatchObject({ outcomeUnknown: true, retryable: false });
    });
  }

  // #1443: Green Invoice's documents don't say a 5xx means nothing was made, so none is retried.
  for (const status of [500, 502, 503]) {
    it(`#1443: a ${status} is unclear, never made again by itself`, async () => {
      vi.stubGlobal('fetch', vi.fn(async () => new Response('busy', { status })));
      expect(await issue()).toMatchObject({ outcomeUnknown: true, retryable: false });
    });
  }

  it('a clear refusal (4xx) is not unclear', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('bad', { status: 400 })));
    expect(await issue()).toMatchObject({ outcomeUnknown: false, retryable: false });
  });

  it('every call has a time limit', async () => {
    const f = vi.fn(async () => new Response('bad', { status: 400 }));
    vi.stubGlobal('fetch', f);
    await issue();
    expect((f.mock.calls[0] as unknown as [string, RequestInit])[1].signal).toBeInstanceOf(AbortSignal);
  });
});
