/**
 * Payments from the studio's own sheet in the example studios, and their receipts: the same presses
 * as the real ones (supabase/functions/send-imported-receipts and the save_imported_income_* functions). Making sends nothing. Made-up names and amounts.
 */
import { receiptBox, receiptNeedsClientEmail, type ReceiptPaymentFacts } from '@shared/paymentReceipt';
import { IMPORTED_PAYMENT_REF, rowState, type ImportedRowFacts } from '@shared/importedReceipts';
import { manualPaymentMethodFromText } from '@shared/paymentMethods';
import { DemoRpcError, type DemoContext, type FunctionHandler, type Row, type RpcHandler } from './fakeSupabase';
import { resolveClient } from './rpcs';
import { sendStudioCopy, studioCopyGoes, studioCopyWent } from './recordedPayment';
import { DEMO_INVOICE_HOST } from './seed';

const rows = (ctx: DemoContext, table: string): Row[] => ctx.db[table] ?? (ctx.db[table] = []);

function income(ctx: DemoContext, id: unknown): Row {
  const row = rows(ctx, 'imported_income').find((r) => r.id === id);
  if (!row) throw new DemoRpcError('Income row not found');
  return row;
}
const samePayer = (ctx: DemoContext, row: Row) =>
  rows(ctx, 'imported_income').filter((r) => r.id === row.id || (!!row.payer_name && r.payer_name === row.payer_name && !r.payment_id));

export const importedReceiptRpcs: Record<string, RpcHandler> = {
  save_imported_income_email: (args, ctx) => {
    const row = income(ctx, args.p_income_id);
    const email = String(args.p_email ?? '').trim().toLowerCase() || null;
    const owner = email && rows(ctx, 'people').find((p) => String(p.email ?? '').toLowerCase() === email && p.id !== row.person_id);
    if (owner) return { ok: false, reason: 'in_use', name: owner.name };
    const client = rows(ctx, 'people').find((p) => p.id === row.person_id);
    if (client) client.email = email;
    else for (const r of samePayer(ctx, row)) r.payer_email = email;
    return { ok: true };
  },
  save_imported_income_method: (args, ctx) => {
    income(ctx, args.p_income_id).studio_method = args.p_method;
    return null;
  },
  set_imported_income_client: (args, ctx) => {
    const row = income(ctx, args.p_income_id);
    const list = samePayer(ctx, row);
    for (const r of list) Object.assign(r, { person_id: args.p_person_id ?? null, person_set_by_studio: true, suggested_person_id: null });
    return list.length;
  },
  save_imported_income_send: (args, ctx) => {
    const list = rows(ctx, 'imported_income').filter((r) => (args.p_income_ids as string[]).includes(String(r.id)));
    for (const r of list) r.send_to_client = args.p_send;
    return list.length;
  },
  save_imported_income_comment: (args, ctx) => {
    income(ctx, args.p_income_id).receipt_comment = String(args.p_comment ?? '').trim() || null;
    return null;
  },
};

export const importedReceiptFunctions: Record<string, FunctionHandler> = {
  'send-imported-receipts': (body, ctx) => {
    const tenant = rows(ctx, 'tenants')[0];
    const results = (body.rows as Array<{ income_id: string; comment?: string }>).map(({ income_id, comment }) => {
      const row = rows(ctx, 'imported_income').find((r) => r.id === income_id);
      const no = (reason: string) => ({ income_id, ok: false, reason });
      if (!row) return no('not_found');
      const state = rowState(row as unknown as ImportedRowFacts);
      if (state !== 'needs_receipt') return no(state === 'sent' ? 'already_sent' : state === 'old_receipt' ? 'has_old_receipt' : 'not_positive');
      const client = rows(ctx, 'people').find((p) => p.id === row.person_id);
      const email = ((client?.email || row.payer_email) as string | null) ?? null;
      const method = manualPaymentMethodFromText(row.studio_method as string) ?? manualPaymentMethodFromText(row.payment_method as string);
      if (!row.payer_name && !client?.name) return no('no_name');
      if (!method) return no('no_method');
      if (!email && receiptNeedsClientEmail(tenant?.invoicing_provider as string)) return no('no_email');
      const person = resolveClient(ctx, { personId: (row.person_id as string | null) ?? null, name: (row.payer_name ?? client?.name) as string, email });
      const id = ctx.uuid();
      const number = String(30800 + rows(ctx, 'payments').length);
      rows(ctx, 'payments').push({
        id, tenant_id: row.tenant_id, person_id: person.person_id, account_id: person.account_id, offering_id: null, engagement_id: null,
        charge_type: 'initial', provider: 'manual', provider_payment_ref: `${IMPORTED_PAYMENT_REF}${row.id as string}`, payment_method: method, status: 'succeeded', currency: 'ILS',
        total_amount_minor: row.amount_minor, pretax_amount_minor: 0, vat_amount_minor: 0, vat_rate: 0,
        paid_at: `${String(row.income_date)}T12:00:00.000Z`, created_at: ctx.now(), description: row.job_name ?? null,
        document_name: row.payer_name, document_comment: comment || row.receipt_comment || null, document_send_after_issue: false,
        external_document_number: number, issued_document_kind: 'receipt',
        invoice_url: `${DEMO_INVOICE_HOST}/${id}`,
      });
      Object.assign(row, { payment_id: id, person_id: person.person_id, person_set_by_studio: true });
      const made = rows(ctx, 'payments').find((p) => p.id === id)!;
      const box = receiptBox(
        { ...made, document_queue: rows(ctx, 'document_queue').filter((q) => q.payment_id === id) } as unknown as ReceiptPaymentFacts,
        { invoicingProvider: tenant?.invoicing_provider as string, clientEmail: email },
      );
      if (box.state === 'can_create') return { income_id, ok: false, reason: 'refused', problem: box.problem, answer: box.answer, payment_id: id };
      if (studioCopyGoes(ctx)) {
        sendStudioCopy(ctx, number, String(row.payer_name ?? ''), `${DEMO_INVOICE_HOST}/${id}`);
        studioCopyWent(ctx, id);
      }
      return { income_id, ok: true, payment_id: id };
    });
    return { results, sent: results.filter((r) => r.ok).length };
  },
};

export interface SheetPayment {
  n: number;
  /** Days from today. */
  days: number;
  payer: string;
  amount: number;
  method: string;
  personId?: string;
  email?: string;
  job?: string;
  /** Under the sheet's "Type of job" heading. */
  kind?: string;
  note?: string;
  oldReceipt?: string;
}

/** The example studio's own sheet, as rows of imported_income. */
export function sheetPayments(tenantId: string, id: (n: number) => string, day: (days: number) => string, at: (days: number) => string, list: SheetPayment[]): Row[] {
  return list.map((p) => ({
    id: id(2600 + p.n), tenant_id: tenantId, import_batch_id: null, income_date: day(p.days), amount_minor: p.amount * 100,
    payer_name: p.payer, payer_email: p.email ?? null, payment_method: p.method, job_name: p.job ?? null, description: p.note ?? null,
    extra: p.kind ? [{ label: 'Type of job', value: p.kind }] : [], receipt_book: null, receipt_number: p.oldReceipt ?? null, receipt_extra: [],
    payment_id: null, person_id: p.personId ?? null, person_set_by_studio: false, suggested_person_id: null, studio_method: null,
    receipt_comment: null, send_to_client: null, no_receipts_or_sign_in: false, created_at: at(p.days),
  }));
}
