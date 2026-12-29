/**
 * The receipt box works in the website's example studio: make sends the client nothing (the studio
 * gets its own copy, unless "Email me every receipt" is off), send lands in
 * "Sent messages" (owner, 29 Dec 2026: "the create and send must be separate").
 * Run: pnpm -C apps/web test receipts.test.ts
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { receiptBox } from '@shared/paymentReceipt';
import { DEMO_FUNCTIONS } from './handlers';
import { getOutbox } from './outbox';
import { DEMO_RECEIPT_TOKEN } from './receipts';
import { ADMIN_USER_ID, buildSeed, DEMO_INVOICE_HOST } from './seed';
import type { DemoContext, Row } from './fakeSupabase';

let db: ReturnType<typeof buildSeed>;
const ctx = () => ({ db, user: { id: ADMIN_USER_ID, email: 'studio@example.com' }, uuid: () => 'new-id', now: () => '2026-12-29T10:00:00Z' }) as unknown as DemoContext;
const press = (body: Row) => DEMO_FUNCTIONS['admin-resend-document'](body, ctx()) as Record<string, unknown>;

beforeEach(() => {
  db = buildSeed();
});

describe('receipts in the example studio', () => {
  it('make, then send, are two presses', () => {
    const payment = db.payments[0] as Row;
    Object.assign(payment, { provider: 'manual', payment_method: 'cash', external_document_number: null, invoice_url: null, issued_document_kind: null, document_sent_at: null, document_sent_via: null });
    const before = getOutbox().length;
    expect(press({ action: 'create', payment_id: payment.id, then: 'later' })).toMatchObject({ ok: true, box: { state: 'made', sentAt: null } });
    expect(getOutbox()).toHaveLength(before + 1);
    expect(getOutbox()[0].to).toBe('studio@example.com');
    expect(press({ action: 'create', payment_id: payment.id, then: 'later' })).toMatchObject({ ok: false, reason: 'not_possible' });
    expect(press({ action: 'send', payment_id: payment.id })).toMatchObject({ ok: true, box: { sentVia: 'email' } });
    expect(getOutbox()).toHaveLength(before + 2);
    expect(getOutbox()[0].to).not.toBe('studio@example.com');
  });

  it('"Email me every receipt" off: making one emails nobody', () => {
    Object.assign(db.tenants[0], { email_every_receipt: false });
    const payment = db.payments[0] as Row;
    Object.assign(payment, { provider: 'manual', payment_method: 'cash', external_document_number: null, invoice_url: null, issued_document_kind: null, document_sent_at: null, document_sent_via: null });
    const before = getOutbox().length;
    expect(press({ action: 'create', payment_id: payment.id, then: 'later', comment: 'Family photos' })).toMatchObject({ ok: true });
    expect(getOutbox()).toHaveLength(before);
    expect(payment.document_comment).toBe('Family photos');
  });

  it('opens, and goes by WhatsApp to "Sent messages", never to a real number', () => {
    const id = (db.payments[0] as Row).id as string;
    const url = `${DEMO_INVOICE_HOST}/${id}`;
    expect(press({ action: 'file', payment_id: id })).toEqual({ ok: true, url });
    expect(press({ action: 'files', payment_ids: [id, 'nope'] })).toEqual({ ok: true, files: [{ payment_id: id, url }] });
    const sent = press({ action: 'whatsapp', payment_id: id });
    expect(sent).toMatchObject({ ok: true, phone: null, token: `${DEMO_RECEIPT_TOKEN}${id}` });
    expect(getOutbox()[0].subject).toMatch(/^WhatsApp: receipt/);
    expect(press({ action: 'open', token: sent.token })).toEqual({ url });
  });

  it('every made receipt in the example says what it is', () => {
    const made = (db.payments as Row[]).filter((p) => p.external_document_number);
    expect(made.length).toBeGreaterThan(0);
    for (const p of made) {
      expect(p.issued_document_kind).toBeTruthy();
      expect(receiptBox(p as never, { invoicingProvider: 'ypay', clientEmail: 'dana@example.com' }).state).toBe('made');
    }
  });
});
