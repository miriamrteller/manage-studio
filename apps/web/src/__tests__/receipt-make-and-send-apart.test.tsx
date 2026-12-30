/**
 * "The create and send must be separate" (owner, 29 Dec 2026): Make receipt makes the receipt and
 * sends nothing; the send buttons wait, greyed, until there is one. The box calls the document what was
 * issued, and never says "not sent yet" about one from before sends were written down.
 * Run: pnpm -C apps/web test receipt-make-and-send-apart.test.tsx
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { PaymentReceiptBox } from '@/features/receipts/PaymentReceiptBox';
import { receiptNotSentIsKnown, receiptWord } from '@shared/paymentReceipt';
import { renderInApp, setLanguage, setTenant } from './helpers/verticalHarness';

vi.mock('@/hooks/useTenant', async () => (await import('./helpers/fakeTenantState')).tenantHookMock());
vi.mock('@/hooks/useLanguage', async () => (await import('./helpers/fakeTenantState')).languageHookMock());
vi.mock('@/features/whats-new/useEarlyFeatures', () => ({ useIsReleased: () => () => true }));

const db = vi.hoisted(() => ({ row: {} as Record<string, unknown>, calls: [] as Array<Record<string, unknown>>, updates: [] as Array<Record<string, unknown>> }));
vi.mock('@/lib/supabase', () => {
  const chain: Record<string, unknown> = {};
  for (const m of ['select', 'eq', 'order', 'limit']) chain[m] = () => chain;
  chain.update = (payload: Record<string, unknown>) => {
    db.updates.push(payload);
    db.row = { ...db.row, person: { ...(db.row.person as object), ...payload } };
    return chain;
  };
  // update().eq().eq() is awaited itself.
  chain.then = (done: (v: unknown) => unknown) => Promise.resolve({ data: null, error: null }).then(done);
  chain.maybeSingle = async () => ({ data: db.row, error: null });
  return {
    supabase: {
      from: () => chain,
      functions: {
        invoke: async (_name: string, { body }: { body: Record<string, unknown> }) => {
          db.calls.push(body);
          if (body.action === 'create') {
            db.row = { ...db.row, external_document_id: 'd1', external_document_number: '1042', invoice_url: 'https://x.test/1', document_send_after_issue: false };
          }
          return { data: { ok: true, box: { state: 'made' }, sent_to: 'dana@example.com' }, error: null };
        },
      },
    },
  };
});

const unpaidFor = {
  id: 'p1', status: 'succeeded', charge_type: 'initial', provider: 'manual', payment_method: 'cash', external_document_id: null,
  external_document_number: null, invoice_url: null, document_pdf_path: null, document_sent_at: null, document_sent_via: null,
  document_send_after_issue: true, issued_document_kind: null, paid_at: '2026-12-28T10:00:00Z', document_queue: [],
  person: { id: 'c1', name: 'Dana', email: 'dana@example.com' },
};
const show = () => renderInApp(<PaymentReceiptBox paymentId="p1" />);

beforeEach(async () => {
  db.calls = [];
  db.updates = [];
  db.row = { ...unpaidFor };
  setTenant('generic', { invoicing_provider: 'takbull' });
  await setLanguage('en');
});

describe('one press makes it, and sending is a press of its own', () => {
  it('Make receipt makes it and sends nothing; only then can it be opened or sent', async () => {
    show();
    const make = await screen.findByRole('button', { name: 'Make receipt' });
    // The three are in view, and wait for it.
    const waiting = within(screen.getByTestId('send-choices-waiting')).getAllByRole('button');
    expect(waiting.map((b) => b.textContent)).toEqual(['Send to me', 'Send to client', 'Send to both']);
    for (const b of waiting) expect(b).toBeDisabled();
    // Bug (owner, 29 Dec 2026): "the make receipt button needs to be pressed twice". One press makes
    // it; pressed again meanwhile, still one receipt.
    fireEvent.click(make);
    fireEvent.click(make);
    expect(await screen.findByRole('button', { name: 'Open receipt' })).toBeInTheDocument();
    expect(db.calls).toEqual([{ action: 'create', payment_id: 'p1', then: 'later' }]);
    expect(screen.getByText(/not sent yet/)).toBeInTheDocument();
    // Pressed twice at once, it is sent once.
    fireEvent.click(screen.getByRole('button', { name: 'Send to client' }));
    fireEvent.click(screen.getByRole('button', { name: 'Send to client' }));
    await waitFor(() => expect(db.calls).toHaveLength(2));
    expect(db.calls[1]).toEqual({ action: 'send', payment_id: 'p1', to_client: true, to_studio: false });
  });

  it('YPay needs the client’s email first: Make waits for it, and still sends nothing', async () => {
    setTenant('generic', { invoicing_provider: 'ypay' });
    db.row = { ...unpaidFor, person: { id: 'c1', name: 'Dana', email: null } };
    show();
    const make = await screen.findByRole('button', { name: 'Make receipt' });
    expect(make).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Client's email"), { target: { value: 'dana@example.com' } });
    expect(make).toBeEnabled();
    fireEvent.click(make);
    // The press saves the email on the client first (29 Dec 2026: it saves by itself), then makes it.
    await waitFor(() => expect(db.calls).toEqual([{ action: 'create', payment_id: 'p1', then: 'later' }]));
    expect(db.updates).toEqual([{ email: 'dana@example.com' }]);
  });

  it('a client who gets no receipts: made and opened, never sent to them, and the studio can change that', async () => {
    db.row = { ...unpaidFor, external_document_id: 'd1', external_document_number: '1042', invoice_url: 'https://x.test/1', person: { ...unpaidFor.person, no_receipts_or_sign_in: true } };
    show();
    expect(await screen.findByRole('button', { name: 'Open receipt' })).toBeInTheDocument();
    // Send can only email it to the studio itself.
    expect(screen.getByRole('button', { name: 'Send to client' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Send to both' })).toBeDisabled();
    expect(screen.queryByRole('button', { name: /whatsapp/i })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Send to me' }));
    await waitFor(() => expect(db.calls).toEqual([{ action: 'send', payment_id: 'p1', to_client: false, to_studio: true }]));
    expect(screen.getByText(/not sent, this client isn't sent receipts/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Change' }));
    expect(screen.getByRole('checkbox', { name: 'No receipts sent, and no sign-in, for this client' })).toBeChecked();
  });

  it('Hebrew', async () => {
    await setLanguage('he');
    show();
    expect(await screen.findByRole('button', { name: 'הפקת קבלה' })).toBeInTheDocument();
    for (const b of screen.getAllByRole('button', { name: /שליחה/ })) expect(b).toBeDisabled();
  });
});

describe('the words follow what was issued', () => {
  it('a card payment’s invoice is an invoice, in English and Hebrew', async () => {
    db.row = { ...unpaidFor, provider: 'takbull', payment_method: 'card', external_document_id: 'd2', external_document_number: '2051', invoice_url: 'https://x.test/2', issued_document_kind: 'tax_invoice_receipt', document_sent_at: '2026-12-28T10:00:00Z', document_sent_via: 'email' };
    const en = show();
    expect(await screen.findByText('Invoice 2051')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Open invoice' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Send to client again' })).toBeInTheDocument();
    en.unmount();
    await setLanguage('he');
    show();
    expect(await screen.findByText('חשבונית 2051')).toBeInTheDocument();
  });

  it('receiptWord: what was issued, else a receipt for recorded money and a neutral word for a card', () => {
    expect(receiptWord({ issued_document_kind: 'receipt', payment_method: 'card' })).toBe('receipt');
    expect(receiptWord({ issued_document_kind: 'tax_invoice_receipt', payment_method: 'cash' })).toBe('invoice');
    expect(receiptWord({ issued_document_kind: null, payment_method: 'bit' })).toBe('receipt');
    expect(receiptWord({ issued_document_kind: null, payment_method: 'card' })).toBe('document');
  });

  it('"not sent yet" only when we know: never for one from before 24 Dec 2026 that went out by itself', async () => {
    expect(receiptNotSentIsKnown({ paid_at: '2026-11-18T09:00:00Z' })).toBe(false);
    expect(receiptNotSentIsKnown({ paid_at: '2026-11-18T09:00:00Z', document_send_after_issue: false })).toBe(true);
    expect(receiptNotSentIsKnown({ paid_at: '2026-12-28T09:00:00Z' })).toBe(true);
    db.row = { ...unpaidFor, external_document_id: 'd3', external_document_number: '900', invoice_url: 'https://x.test/3', paid_at: '2026-11-18T09:00:00Z' };
    show();
    expect(await screen.findByText('Receipt 900')).toBeInTheDocument();
    expect(screen.queryByText(/not sent yet/)).toBeNull();
  });
});
