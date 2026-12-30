/**
 * The receipt box in the example studios: the same presses as the real one
 * (supabase/functions/admin-resend-document), the same rule (@shared/paymentReceipt).
 * Making sends nothing; a sent one lands in the demo outbox.
 */
import { receiptBox, type ReceiptPaymentFacts } from '@shared/paymentReceipt';
import { DemoRpcError, type DemoContext, type FunctionHandler, type Row } from './fakeSupabase';
import { sendToOutbox } from './outbox';
import { canRead } from './rls';
import { sendStudioCopy, studioCopyGoes, studioCopyWent } from './recordedPayment';
import { DEMO_INVOICE_HOST } from './seed';

/** Starts the key in a demo receipt's WhatsApp link, so the demo bar knows it. */
export const DEMO_RECEIPT_TOKEN = 'demo-receipt-';

const rows = (ctx: DemoContext, table: string): Row[] => ctx.db[table] ?? (ctx.db[table] = []);

function facts(ctx: DemoContext, payment: Row): ReceiptPaymentFacts {
  return {
    ...payment,
    document_queue: rows(ctx, 'document_queue').filter((q) => q.payment_id === payment.id),
  } as unknown as ReceiptPaymentFacts;
}

export const receiptFunctions: Record<string, FunctionHandler> = {
  'admin-resend-document': (body, ctx) => {
    const payments = rows(ctx, 'payments');
    const link = (p: Row | undefined): string | null => (p?.invoice_url as string | null | undefined) ?? null;

    // The client's own link from WhatsApp: no sign-in, one receipt.
    if (body.action === 'open') {
      const url = link(payments.find((p) => `${DEMO_RECEIPT_TOKEN}${String(p.id)}` === body.token));
      return url ? { url } : { ok: false, reason: 'not_found' };
    }

    const readable = (id: unknown) => payments.find((p) => p.id === id && canRead('payments', p, ctx));
    const role = ctx.user ? rows(ctx, 'user_profiles').find((u) => u.id === ctx.user?.id)?.role : null;
    if (!Array.isArray(role) || !role.includes('tenant_admin')) throw new DemoRpcError('tenant_admin role required');

    if (body.action === 'files') {
      const files = (body.payment_ids as string[]).flatMap((id) => {
        const url = link(readable(id));
        return url ? [{ payment_id: id, url }] : [];
      });
      return { ok: true, files };
    }
    const payment = readable(body.payment_id);
    if (!payment) return { ok: false, reason: 'not_found' };
    if (body.action === 'file') return link(payment) ? { ok: true, url: link(payment) } : { ok: false, reason: 'no_file' };

    const person = rows(ctx, 'people').find((p) => p.id === payment.person_id);
    const tenant = rows(ctx, 'tenants').find((t) => t.id === payment.tenant_id);
    const boxNow = () =>
      receiptBox(facts(ctx, payment), {
        invoicingProvider: tenant?.invoicing_provider as string | null | undefined,
        clientEmail: person?.email as string | null | undefined,
      });
    const box = boxNow();
    /** An email typed in the box is kept on the client, as in the real function. */
    const emailTo = (): string | null => {
      if (person && !person.email && body.email) person.email = body.email;
      return (person?.email as string | null | undefined) ?? null;
    };

    // "No receipts sent, and no sign-in, for this client": made and opened, never sent.
    const toClient = body.action !== 'send' || body.to_client !== false;
    const sendsIt = (body.action === 'send' && toClient) || body.action === 'whatsapp' || body.then === 'email';
    if (person?.no_receipts_or_sign_in === true && sendsIt) return { ok: false, reason: 'no_receipts_for_client', box };
    // From the old system and marked "Don't send this receipt to the client".
    const sheetRow = rows(ctx, 'imported_income').find((r) => r.payment_id === payment.id);
    if (sendsIt && sheetRow && sheetRow.send_to_client !== true) return { ok: false, reason: 'marked_not_to_send', box };

    if (body.action === 'comment') {
      if (box.state !== 'can_create') return { ok: false, reason: 'not_possible', box };
      payment.document_comment = body.comment || null;
      return { ok: true, box };
    }

    if (body.action === 'create') {
      if (box.state !== 'can_create') return { ok: false, reason: 'not_possible', box };
      const sends = body.then === 'email';
      if ((box.needsEmail || sends) && !emailTo()) return { ok: false, reason: 'email_needed', box };
      Object.assign(payment, {
        external_document_number: String(30500 + payments.length),
        issued_document_kind: 'receipt',
        invoice_url: `${DEMO_INVOICE_HOST}/${String(payment.id)}`,
        document_send_after_issue: sends,
        receipt_later: false,
        ...(body.comment ? { document_comment: body.comment } : {}),
      });
      if (studioCopyGoes(ctx)) {
        sendStudioCopy(ctx, String(payment.external_document_number), String(person?.name ?? ''), String(payment.invoice_url));
        studioCopyWent(ctx, String(payment.id));
      }
      if (!sends) return { ok: true, box: boxNow() };
    } else if (box.state !== 'made') {
      return { ok: false, reason: 'not_possible', box };
    }

    // "Email to me": the studio's own copy.
    const copyTo = body.action === 'send' && body.to_studio === true ? [ctx.user?.email ?? ''].filter(Boolean) : [];
    for (const to of copyTo) {
      sendToOutbox({
        to,
        subject: `Receipt ${String(payment.external_document_number)} for ${String(person?.name ?? '')}`,
        body: 'Your copy of the receipt.',
        link: { label: 'Open the receipt', href: `${DEMO_INVOICE_HOST}/${String(payment.id)}` },
      });
      studioCopyWent(ctx, String(payment.id));
    }
    if (!toClient) return { ok: true, box: boxNow(), copy_to: copyTo };

    const byWhatsApp = body.action === 'whatsapp';
    const to = byWhatsApp ? ((person?.phone ?? person?.name ?? '') as string) : emailTo();
    if (!byWhatsApp && !to) return { ok: false, reason: 'email_needed', box };
    Object.assign(payment, { document_sent_at: ctx.now(), document_sent_via: byWhatsApp ? 'whatsapp' : 'email' });
    sendToOutbox({
      to: to ?? '',
      subject: `${byWhatsApp ? 'WhatsApp: receipt' : 'Receipt'} ${String(payment.external_document_number)} from ${String(tenant?.name ?? '')}`,
      body: `Hi ${String(person?.name ?? '')}, here is your receipt. Thank you!`,
      link: { label: 'Open the receipt', href: `${DEMO_INVOICE_HOST}/${String(payment.id)}` },
    });
    if (!byWhatsApp) return { ok: true, box: boxNow(), sent_to: to, ...(copyTo.length > 0 ? { copy_to: copyTo } : {}) };
    return { ok: true, box: boxNow(), token: `${DEMO_RECEIPT_TOKEN}${String(payment.id)}`, phone: null, name: person?.name ?? null };
  },
};
