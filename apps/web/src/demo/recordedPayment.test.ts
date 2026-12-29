/**
 * "Record a payment" works in the website's example studio for everything the form can send, and
 * "Email to client" / "Email to me" decide what lands in "Sent messages" (owner, 29 Dec 2026).
 * The form's own request builder makes the requests, so a new kind of request can't be missed here.
 * Found on the live site: a payment not linked to a project ended with "We couldn't find this".
 * Run: pnpm -C apps/web test recordedPayment.test.ts
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { receiptBox } from '@shared/paymentReceipt';
import { recordPaymentRequest } from '@/features/finance/components/RecordAnyPaymentForm';
import { DEMO_FUNCTIONS } from './handlers';
import { getOutbox } from './outbox';
import { ADMIN_USER_ID, buildSeed } from './seed';
import type { DemoContext, Row } from './fakeSupabase';

type Input = Parameters<typeof recordPaymentRequest>[0];

const STUDIO = 'studio@example.com';
let db: Record<string, Row[]>;
let made = 0;
const ctx = () =>
  ({ db, user: { id: ADMIN_USER_ID, email: STUDIO }, uuid: () => `new-${++made}`, now: () => '2026-12-29T10:00:00Z' }) as unknown as DemoContext;

const client = () => db.people.find((p) => p.email)!;
const input = (over: Partial<Input> = {}): Input => ({
  payer: { personId: client().id as string } as Input['payer'],
  item: null,
  amountMinor: 12300,
  method: 'cash',
  note: 'Album',
  paidOn: '2026-12-29',
  today: '2026-12-29',
  sendConfirmation: true,
  emails: { client: true, me: true },
  ...over,
});
function record(over: Partial<Input> = {}) {
  const before = new Set(getOutbox().map((m) => m.id));
  const { fn, body } = recordPaymentRequest(input(over));
  const result = DEMO_FUNCTIONS[fn](body as Row, ctx()) as Row;
  return {
    payment: db.payments.find((p) => p.id === result.paymentId)!,
    sentTo: getOutbox().filter((m) => !before.has(m.id)).map((m) => m.to).sort(),
  };
}
const openJob = (): Input['item'] => {
  const request = db.job_payment_requests.find((r) => r.status === 'sent' || r.status === 'pending')!;
  return { kind: 'job', requestId: request.id } as unknown as Input['item'];
};

beforeEach(() => {
  db = buildSeed() as unknown as Record<string, Row[]>;
});

describe('recording a payment in the example studio', () => {
  it('"Other", with a note, is recorded for the client', () => {
    const { payment } = record();
    expect(payment).toMatchObject({
      person_id: client().id, total_amount_minor: 12300, status: 'succeeded', provider: 'manual',
      payment_method: 'cash', description: 'Album', offering_id: null,
    });
  });

  it('something the studio sells is linked to it', () => {
    const offering = db.offerings[0];
    expect(record({ item: { kind: 'offering', offeringId: offering.id } as unknown as Input['item'] }).payment.offering_id).toBe(offering.id);
  });

  it('someone not in the list becomes a client', () => {
    const { payment, sentTo } = record({ payer: { newName: 'Noa Example', newEmail: 'noa@example.com' } as Input['payer'] });
    expect(db.people.find((p) => p.id === payment.person_id)).toMatchObject({ name: 'Noa Example', email: 'noa@example.com' });
    expect(sentTo).toEqual(['noa@example.com', STUDIO].sort());
  });

  it('keeps the date paid', () => {
    expect(record({ paidOn: '2026-12-01' }).payment.paid_at).toMatch(/^2026-12-01/);
  });

  for (const [what, item] of [['not linked to a project', () => null], ['of a project', openJob]] as const) {
    it(`a payment ${what}: each box decides its own email, and the receipt is made either way`, () => {
      const outcomes = [
        { client: true, me: true },
        { client: true, me: false },
        { client: false, me: true },
        { client: false, me: false },
      ].map((emails) => {
        db = buildSeed() as unknown as Record<string, Row[]>;
        const { payment, sentTo } = record({ item: item(), emails });
        const email = db.people.find((p) => p.id === payment.person_id)!.email as string;
        expect(sentTo).toEqual([...(emails.client ? [email] : []), ...(emails.me ? [STUDIO] : [])].sort());
        const box = receiptBox(payment as never, { invoicingProvider: 'ypay', clientEmail: email });
        expect(db.tenants[0]).toMatchObject({ receipt_email_client: emails.client, receipt_email_studio: emails.me });
        return { state: box.state, sent: !!payment.document_sent_at };
      });
      expect(outcomes).toEqual([true, true, false, false].map((sent) => ({ state: 'made', sent })));
    });
  }

  it('never emails a client marked "No receipts or sign-in"', () => {
    client().no_receipts_or_sign_in = true;
    const { payment, sentTo } = record();
    expect(sentTo).toEqual([STUDIO]);
    expect(payment.document_sent_at).toBeNull();
  });

  it('a studio with no invoicing service records the payment with no receipt', () => {
    db.tenants[0].invoicing_provider = 'none';
    const { payment, sentTo } = record({ emails: undefined });
    expect(payment).toMatchObject({ status: 'succeeded', invoice_url: null });
    expect(sentTo).toEqual([]);
  });
});
