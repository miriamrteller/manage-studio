/**
 * "Make imported payments from clients default checked not to send to them" (owner, 29 Dec 2026):
 * a payment from the studio's sheet starts with "Don't send this receipt to the client" ticked, for one
 * and for several, and can't go to its client until the studio unticks it. And the three send buttons:
 * who each sends to, and when it was last sent.
 * Run: pnpm -C apps/web test imported-receipt-client-unticked.test.tsx
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { renderInApp, setLanguage, setTenant } from './helpers/verticalHarness';

vi.mock('@/hooks/useTenant', async () => (await import('./helpers/fakeTenantState')).tenantHookMock());
vi.mock('@/hooks/useLanguage', async () => (await import('./helpers/fakeTenantState')).languageHookMock());
vi.mock('@/features/whats-new/useEarlyFeatures', () => ({ useIsReleased: () => () => true }));

const h = vi.hoisted(() => ({ payments: {} as Record<string, unknown>, sent: [] as Array<Record<string, unknown>>, rpc: [] as unknown[], copyWent: null as string | null, copyFails: false, copyFailed: false, saving: null as Promise<void> | null, tables: [] as string[] }));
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
      chain.maybeSingle = async () => ({ data: structuredClone(h.payments[id] ?? null), error: null });
      chain.then = (done: (v: unknown) => unknown) => Promise.resolve(table === 'audit_log' && h.copyFails ? { data: null, error: new Error('no') } : { data: table === 'audit_log' ? (h.copyWent ? [{ created_at: h.copyWent }] : []) : [{ email: 'owner@example.com' }], error: null }).then(done);
      return chain;
    },
    rpc: async (name: string, args: { p_income_ids: string[]; p_send: boolean }) => {
      h.rpc.push([name, args]);
      await h.saving;
      for (const p of Object.values(h.payments) as Array<{ sheet_row?: Array<{ id: string; send_to_client: boolean | null }> }>)
        for (const r of p.sheet_row ?? []) if (args.p_income_ids.includes(r.id)) r.send_to_client = args.p_send;
      return { data: 1, error: null };
    },
    functions: { invoke: async (_n: string, { body }: { body: Record<string, unknown> }) => { h.sent.push(body); return { data: { ok: true, box: { state: 'made' }, ...(h.copyFailed ? { copy_failed: true } : {}) }, error: null }; } },
  },
}));

import { PaymentReceiptBox } from '@/features/receipts/PaymentReceiptBox';
import { MadeNotSent } from '@/features/receipts/MadeNotSent';

const payment = (id: string, ref: string) => ({
  id, provider_payment_ref: ref, status: 'succeeded', charge_type: 'initial', provider: 'manual', payment_method: 'cash', external_document_id: `d-${id}`,
  external_document_number: '1042', invoice_url: 'https://x.test/1', document_sent_at: null, document_sent_via: null, document_send_after_issue: false,
  paid_at: '2026-12-01T12:00:00Z', total_amount_minor: 100, currency: 'ILS', document_queue: [], sheet_row: ref.startsWith('manual_import_') ? [{ id: `i-${id}`, extra: null, send_to_client: null }] : [], person: { id: `c-${id}`, name: 'Dana', email: `${id}@example.com`, no_receipts_or_sign_in: false },
});

beforeEach(async () => {
  Object.assign(h, { sent: [], rpc: [], copyWent: null, copyFails: false, copyFailed: false, saving: null, tables: [] });
  h.payments = { old: payment('old', 'manual_import_r1'), old2: payment('old2', 'manual_import_r2'), fresh: payment('fresh', 'manual_standalone_x'), fresh2: payment('fresh2', 'manual_e1_x') };
  setTenant('photographer', { invoicing_provider: 'ypay' });
  await setLanguage('en');
});

const TICK = 'Don’t send this receipt to the client';
const send = (to: 'me' | 'client') => within(screen.getByTestId(`send-to-${to}`)).getByRole('button');

describe('one receipt', () => {
  it.each([['en', TICK, 'Send to client'], ['he', 'לא לשלוח את הקבלה הזו ללקוח', 'שליחה ללקוח']] as const)('%s: an old payment starts as "don’t send"; unticked, one press sends it', async (language, tick, client) => {
    await setLanguage(language);
    renderInApp(<PaymentReceiptBox paymentId="old" />);
    const box = await screen.findByRole('checkbox', { name: tick });
    expect(box).toBeChecked();
    expect(screen.getByRole('button', { name: client })).toBeDisabled();
    expect(within(screen.getByTestId('send-to-both')).getByRole('button')).toBeDisabled();
    // The studio's own copy can always go.
    expect(send('me')).toBeEnabled();
    fireEvent.click(box);
    await waitFor(() => expect(h.rpc).toEqual([['save_imported_income_send', { p_income_ids: ['i-old'], p_send: true }]]));
    await waitFor(() => expect(send('client')).toBeEnabled());
    expect(h.sent).toEqual([]);
    fireEvent.click(send('client'));
    await waitFor(() => expect(h.sent).toEqual([{ action: 'send', payment_id: 'old', to_client: true, to_studio: false }]));
    // The remembered choice for new payments (tenants.receipt_email_client) is never written.
    expect(h.tables).not.toContain('update:tenants');
  });

  it('while the tick is being saved, nothing can be sent to the client', async () => {
    (h.payments.old as { sheet_row: Array<{ send_to_client: boolean }> }).sheet_row[0].send_to_client = true;
    let saved = () => {};
    h.saving = new Promise<void>((done) => { saved = done; });
    renderInApp(<PaymentReceiptBox paymentId="old" />);
    await waitFor(() => expect(send('client')).toBeEnabled());
    fireEvent.click(screen.getByRole('checkbox', { name: TICK }));
    await waitFor(() => expect(send('client')).toBeDisabled());
    fireEvent.click(send('client'));
    saved();
    expect(await screen.findByText(/Untick it to send/)).toBeInTheDocument();
    expect(send('client')).toBeDisabled();
    expect(h.sent).toEqual([]);
  });

  it('a payment recorded here has no such tick, and can be sent', async () => {
    renderInApp(<PaymentReceiptBox paymentId="fresh" />);
    expect(await screen.findByRole('button', { name: 'Send to client' })).toBeEnabled();
    expect(screen.queryByRole('checkbox', { name: TICK })).toBeNull();
  });
});

describe('several at once', () => {
  const show = (...ids: string[]) => renderInApp(<MadeNotSent items={ids.map((paymentId) => ({ paymentId, name: paymentId, facts: '' }))} />);
  const top = () => within(screen.getByTestId('send-several'));

  it('all of them old: none can go to a client, and it says why', async () => {
    show('old', 'old2');
    expect(await screen.findByRole('button', { name: 'Send 2 to me' })).toBeEnabled();
    expect(top().getByRole('button', { name: 'Send to client' })).toBeDisabled();
    expect(top().getByText(/Untick it to send/)).toBeInTheDocument();
  });

  it('old and new together: only the new one goes to its client, and the old one is counted', async () => {
    show('fresh', 'old');
    fireEvent.click(await screen.findByRole('button', { name: 'Send 1 to its client' }));
    expect(top().getByText(/1 is marked/)).toBeInTheDocument();
    await waitFor(() => expect(h.sent).toEqual([{ action: 'send', payment_id: 'fresh', to_client: true, to_studio: false }]));
  });

  it('the client’s went and the studio’s copy didn’t: it says so, by name', async () => {
    h.copyFailed = true;
    show('fresh', 'fresh2');
    await screen.findByRole('button', { name: 'Send 2 to me' });
    fireEvent.click(top().getByRole('button', { name: 'Send to both' }));
    expect(await screen.findAllByText(/The copy to you didn't go out/)).toHaveLength(2);
    expect(screen.getByText('2 receipts sent.')).toBeInTheDocument();
  });

  it('none can go, for different reasons: it points to each one, not only to the tick', async () => {
    h.payments.fresh = { ...payment('fresh', 'manual_standalone_x'), person: { id: 'c9', name: 'Dana', email: null, no_receipts_or_sign_in: false } };
    show('fresh', 'old');
    expect(await screen.findByText('None of these can go to a client yet. Each one says why.')).toBeInTheDocument();
  });

  it('when it can’t check which copies went, it says so', async () => {
    h.copyFails = true;
    show('fresh', 'fresh2');
    await screen.findByRole('button', { name: 'Send 2 to me' });
    expect(top().getByText('We couldn’t check if your copy was already sent.')).toBeInTheDocument();
  });

  it('Send to both: each goes to whoever it can', async () => {
    show('fresh', 'old');
    await screen.findByRole('button', { name: 'Send 2 to me' });
    fireEvent.click(top().getByRole('button', { name: 'Send to both' }));
    await waitFor(() => expect(h.sent).toEqual([
      { action: 'send', payment_id: 'fresh', to_client: true, to_studio: true },
      { action: 'send', payment_id: 'old', to_client: false, to_studio: true },
    ]));
  });
});

describe('sent, and when (owner, 29 Dec 2026)', () => {
  const at = { document_sent_at: '2026-12-29T12:05:00Z', document_sent_via: 'email' };

  it('the button says "again" with the date and time beside it; "Send to both" stays the same', async () => {
    h.payments.fresh = { ...payment('fresh', 'manual_standalone_x'), ...at };
    h.copyWent = '2026-12-29T11:30:00Z';
    renderInApp(<PaymentReceiptBox paymentId="fresh" />);
    expect(await screen.findByRole('button', { name: 'Send to client again' })).toBeEnabled();
    expect(screen.getByTestId('send-to-client')).toHaveTextContent('Sent on 29 Dec 2026, 14:05');
    expect(screen.getByRole('button', { name: 'Send to me again' })).toBeEnabled();
    expect(screen.getByTestId('send-to-me')).toHaveTextContent('Sent on 29 Dec 2026, 13:30');
    expect(screen.getByRole('button', { name: 'Send to both' })).toBeEnabled();
  });

  it('opened in WhatsApp says so, as we can’t know it was sent', async () => {
    h.payments.fresh = { ...payment('fresh', 'manual_standalone_x'), ...at, document_sent_via: 'whatsapp' };
    renderInApp(<PaymentReceiptBox paymentId="fresh" />);
    await screen.findByRole('button', { name: 'Send to client again' });
    expect(screen.getByTestId('send-to-client')).toHaveTextContent('Opened in WhatsApp on 29 Dec 2026, 14:05');
  });

  it('when the date can’t be read it says so, and the receipt can still be opened and sent', async () => {
    h.copyFails = true;
    renderInApp(<PaymentReceiptBox paymentId="fresh" />);
    expect(await screen.findByText('We couldn’t check if your copy was already sent.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Open receipt' })).toBeEnabled();
    expect(send('me')).toBeEnabled();
  });

  it('Hebrew', async () => {
    await setLanguage('he');
    h.payments.fresh = { ...payment('fresh', 'manual_standalone_x'), ...at };
    renderInApp(<PaymentReceiptBox paymentId="fresh" />);
    expect(await screen.findByRole('button', { name: 'שליחה ללקוח שוב' })).toBeInTheDocument();
    expect(screen.getByTestId('send-to-client')).toHaveTextContent(/נשלחה ב־.*14:05/);
  });
});
