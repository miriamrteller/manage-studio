/**
 * A payment recorded by hand in the example studios, as at a real one: the date paid, the
 * receipt from the studio's invoicing service, "Email to client", and the studio's own copy
 * (supabase/functions/_shared/payments/receipt-emails.ts). Every way of recording a payment
 * comes through here, so none of them can forget either. Emails go to "Sent messages".
 */
import { currencyOf } from '@shared/currency';
import { documentRouteFor } from '@shared/documentRoute';
import { DemoRpcError, type DemoContext, type Row } from './fakeSupabase';
import { sendToOutbox } from './outbox';
import { fillCameFrom } from './rpcs';
import { DEMO_INVOICE_HOST, TENANT_ID } from './seed';
import { TABLE_DEFAULTS } from './tableDefaults.generated';

const rows = (ctx: DemoContext, table: string): Row[] => ctx.db[table] ?? (ctx.db[table] = []);

/** "Date paid", or now when it is today (the app sends it only for another day). */
export function paidAtOf(ctx: DemoContext, body: Row): string {
  return body.paid_on ? `${String(body.paid_on)}T12:00:00.000Z` : ctx.now();
}

/** The line the server writes when the studio's copy went: "Send to me" then says when. */
export function studioCopyWent(ctx: DemoContext, paymentId: string): void {
  rows(ctx, 'audit_log').push({
    id: ctx.uuid(), tenant_id: TENANT_ID, action: 'payment_document_admin_email_sent', entity_type: 'payment', entity_id: paymentId, created_at: ctx.now(),
  });
}

/** "Email me every receipt" is on, as it is until the studio switches it off in Finance. */
export const studioCopyGoes = (ctx: DemoContext) => !!ctx.user?.email && rows(ctx, 'tenants')[0]?.email_every_receipt !== false;

export function sendStudioCopy(ctx: DemoContext, number: string, name: string, href: string): void {
  sendToOutbox({
    to: String(ctx.user?.email),
    subject: `Receipt ${number} for ${name}`,
    body: 'Your copy of the receipt.',
    link: { label: 'Open the receipt', href },
  });
}

/** Makes the recorded payment's receipt, where the studio has an invoicing service, and emails it. */
export function makeRecordedReceipt(ctx: DemoContext, payment: Row, body: Row): void {
  const tenant = rows(ctx, 'tenants').find((t) => t.id === payment.tenant_id);
  const { route } = documentRouteFor({
    invoicingProvider: tenant?.invoicing_provider as string | null | undefined,
    paymentProvider: 'manual',
    documentKind: 'sale',
  });
  if (route !== 'queue') return;
  // The box starts the same way next time.
  if (tenant && typeof body.email_client === 'boolean') tenant.receipt_email_client = body.email_client;
  if (tenant && typeof body.make_receipt === 'boolean') tenant.receipt_make_now = body.make_receipt;
  // "Make it later" (owner, 29 Dec 2026): nothing is made until the studio presses Make receipt.
  if (body.make_receipt === false) {
    Object.assign(payment, { receipt_later: true, document_send_after_issue: false, document_copy_to_studio: true });
    return;
  }

  const person = rows(ctx, 'people').find((p) => p.id === payment.person_id);
  const clientEmail = person?.no_receipts_or_sign_in === true ? null : ((person?.email as string | null | undefined) ?? null);
  const toClient = body.email_client !== false && body.client_cannot_get_it !== true && clientEmail !== null;
  const toStudio = studioCopyGoes(ctx);
  const number = String(payment.external_document_number ?? 30500 + rows(ctx, 'payments').length);
  const link = { label: 'Open the receipt', href: `${DEMO_INVOICE_HOST}/${String(payment.id)}` };
  Object.assign(payment, {
    external_document_number: number,
    issued_document_kind: 'receipt',
    invoice_url: link.href,
    document_send_after_issue: toClient,
    document_copy_to_studio: toStudio,
    document_comment: typeof body.receipt_comment === 'string' ? body.receipt_comment : null,
    document_sent_at: toClient ? ctx.now() : null,
    document_sent_via: toClient ? 'email' : null,
  });
  if (toStudio) {
    sendStudioCopy(ctx, number, String(person?.name ?? ''), link.href);
    studioCopyWent(ctx, String(payment.id));
  }
  if (toClient) {
    sendToOutbox({
      to: String(clientEmail),
      subject: `Receipt ${number} from ${String(tenant?.name ?? '')}`,
      body: `Hi ${String(person?.name ?? '')}, we received your payment. Here is your receipt. Thank you!`,
      link,
    });
  }
}

/**
 * A payment not linked to an enrolment, booking or project (record-standalone-payment.ts):
 * a client, or someone not in the list who is added as one; an offering, or "Other" with a note.
 */
export function recordStandalonePayment(body: Row, ctx: DemoContext): Row {
  const typed = body.new_person as { name: string; email?: string; came_from?: Row } | undefined;
  let person = rows(ctx, 'people').find((p) => p.id === body.person_id || (!!typed?.email && p.email === typed.email.toLowerCase()));
  if (person && typed) fillCameFrom(ctx, String(person.id), typed.came_from);
  if (!person && typed) {
    person = {
      ...TABLE_DEFAULTS.people,
      id: ctx.uuid(), tenant_id: TENANT_ID, name: typed.name, email: typed.email ?? null,
      ...typed.came_from, created_at: ctx.now(), updated_at: ctx.now(),
    };
    rows(ctx, 'people').push(person);
  }
  if (!person) throw new DemoRpcError('Client not found');
  const offering = rows(ctx, 'offerings').find((o) => o.id === body.offering_id);
  if (body.offering_id && !offering) throw new DemoRpcError('Offering not found');
  const method = String(body.method);
  const tenant = rows(ctx, 'tenants').find((t) => t.id === TENANT_ID);
  const payment: Row = {
    ...TABLE_DEFAULTS.payments,
    id: ctx.uuid(), tenant_id: TENANT_ID, account_id: person.account_id ?? null, person_id: person.id,
    offering_id: offering?.id ?? null, engagement_id: null, billing_account_id: null,
    charge_type: 'initial', provider: 'manual', provider_payment_ref: `manual_standalone_${String(person.id)}_${Date.now()}`,
    payment_method: method, payer_reference: body.reference ?? null,
    pretax_amount_minor: 0, vat_rate: 0, vat_amount_minor: 0,
    total_amount_minor: Number(body.amount_minor),
    currency: currencyOf(offering?.currency as string | undefined, tenant?.currency as string | undefined),
    status: 'succeeded', paid_at: paidAtOf(ctx, body),
    description: body.note ?? [offering?.name, `Manual ${method} payment`].filter(Boolean).join(': '),
    created_by: ctx.user?.id ?? null, approved_by: ctx.user?.id ?? null,
    external_document_number: null, invoice_url: null, created_at: ctx.now(), updated_at: ctx.now(),
  };
  rows(ctx, 'payments').push(payment);
  makeRecordedReceipt(ctx, payment, body);
  return { ok: true, paymentId: payment.id, personId: person.id };
}
