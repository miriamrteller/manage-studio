/**
 * "Make imported payments from clients default checked not to send to them" (owner, 29 Dec 2026):
 * sending the receipt of a payment from the studio's sheet starts with the client unticked, for one
 * and for several, and nothing goes to a client until the studio ticks them. New payments start as before.
 * Run: pnpm -C apps/web test imported-receipt-client-unticked.test.tsx
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { renderInApp, setLanguage, setTenant } from './helpers/verticalHarness';

vi.mock('@/hooks/useTenant', async () => (await import('./helpers/fakeTenantState')).tenantHookMock());
vi.mock('@/hooks/useLanguage', async () => (await import('./helpers/fakeTenantState')).languageHookMock());
vi.mock('@/features/whats-new/useEarlyFeatures', () => ({ useIsReleased: () => () => true }));

const h = vi.hoisted(() => ({ payments: {} as Record<string, unknown>, sent: [] as Array<Record<string, unknown>>, tables: [] as string[] }));
vi.mock('@/lib/supabase', () => ({
  supabase: {
    from: (table: string) => {
      h.tables.push(table);
      let id = '';
      const chain: Record<string, unknown> = {};
      for (const m of ['select', 'contains', 'not', 'order', 'limit']) chain[m] = () => chain;
      // A write is recorded as such: reading the studio's Receipt settings is fine, changing them is not.
      chain.update = () => { h.tables.push(`update:${table}`); return chain; };
      chain.eq = (col: string, v: string) => { if (col === 'id') id = v; return chain; };
      chain.maybeSingle = async () => ({ data: h.payments[id] ?? null, error: null });
      chain.then = (done: (v: unknown) => unknown) => Promise.resolve({ data: [{ email: 'owner@example.com' }], error: null }).then(done);
      return chain;
    },
    functions: { invoke: async (_n: string, { body }: { body: Record<string, unknown> }) => { h.sent.push(body); return { data: { ok: true, box: { state: 'made' } }, error: null }; } },
  },
}));

import { PaymentReceiptBox } from '@/features/receipts/PaymentReceiptBox';
import { MadeNotSent } from '@/features/receipts/MadeNotSent';

const payment = (id: string, ref: string) => ({
  id, provider_payment_ref: ref, status: 'succeeded', charge_type: 'initial', provider: 'manual', payment_method: 'cash', external_document_id: `d-${id}`,
  external_document_number: '1042', invoice_url: 'https://x.test/1', document_sent_at: null, document_sent_via: null, document_send_after_issue: false,
  paid_at: '2026-12-01T12:00:00Z', total_amount_minor: 100, currency: 'ILS', document_queue: [], person: { id: `c-${id}`, name: 'Dana', email: `${id}@example.com`, no_receipts_or_sign_in: false },
});
const box = (label: RegExp) => screen.findByRole('checkbox', { name: label });

beforeEach(async () => {
  h.sent = [];
  h.payments = { old: payment('old', 'manual_import_r1'), old2: payment('old2', 'manual_import_r2'), fresh: payment('fresh', 'manual_standalone_x'), fresh2: payment('fresh2', 'manual_e1_x') };
  setTenant('photographer', { invoicing_provider: 'ypay' });
  await setLanguage('en');
});

describe('one receipt', () => {
  it.each([['en', 'Send receipt', /Email to client/, 'Send'], ['he', 'שליחת קבלה', /מייל ללקוח/, 'שליחה']] as const)('%s: imported starts unticked, and Send waits for a tick', async (language, open, client, send) => {
    await setLanguage(language);
    renderInApp(<PaymentReceiptBox paymentId="old" />);
    fireEvent.click(await screen.findByRole('button', { name: open }));
    const tick = await box(client);
    expect(tick).not.toBeChecked();
    expect(screen.getByRole('button', { name: send })).toBeDisabled();
    fireEvent.click(tick);
    fireEvent.click(screen.getByRole('button', { name: send }));
    await waitFor(() => expect(h.sent).toEqual([{ action: 'send', payment_id: 'old', to_client: true, to_studio: false }]));
    // The remembered choice for new payments (tenants.receipt_email_client) is never written.
    expect(h.tables).not.toContain('update:tenants');
  });

  it('a payment recorded here starts ticked, as before', async () => {
    renderInApp(<PaymentReceiptBox paymentId="fresh" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Send receipt' }));
    expect(await box(/Email to client/)).toBeChecked();
  });
});

describe('several at once', () => {
  const show = (...ids: string[]) => renderInApp(<MadeNotSent items={ids.map((paymentId) => ({ paymentId, name: paymentId, facts: '' }))} />);
  it.each([[['old', 'old2']], [['fresh', 'old']]])('with imported ones (%o) no client is ticked; ticking sends to them', async (ids) => {
    show(...ids);
    const button = await screen.findByRole('button', { name: 'Send 2 receipts' });
    const tick = within(screen.getByTestId('made-not-sent')).getByRole('checkbox', { name: /Email to client/ });
    expect(tick).not.toBeChecked();
    expect(button).toBeDisabled();
    fireEvent.click(tick);
    fireEvent.click(button);
    await waitFor(() => expect(h.sent).toHaveLength(2));
    expect(h.sent.every((b) => b.to_client === true)).toBe(true);
  });

  it('only new ones start ticked, as before', async () => {
    show('fresh', 'fresh2');
    await screen.findByRole('button', { name: 'Send 2 receipts' });
    await waitFor(() => expect(within(screen.getByTestId('made-not-sent')).getByRole('checkbox', { name: /Email to client/ })).toBeChecked());
  });
});
