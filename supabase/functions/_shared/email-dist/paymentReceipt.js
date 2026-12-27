/* @ts-self-types="./paymentReceipt.d.ts" */
import { documentRouteFor } from './documentRoute.js';
import { isManualPaymentMethod } from './paymentMethods.js';
/**
 * The receipt box (owner, 24 Dec 2026). One button on every payment, Send receipt: it makes
 * the receipt and sends it by email or WhatsApp (a clear press, never a side effect). A small
 * quiet link makes it now to send later. Once made, Send receipt sends that same one, as often
 * as needed. A payment never gets a second receipt.
 *
 * Written once here: the app shows the box from it and the Edge Function
 * (admin-resend-document) refuses anything it doesn't allow.
 */
export const RECEIPT_SENT_VIA = ['email', 'whatsapp'];
/**
 * Invoicing services whose own documentation says a receipt needs the client's email.
 * YPay's Document Generator: contact.email is required (YPay API v2.1, section 7.5,
 * https://ypay.co.il/assets/files/api/ypay_api_documentation.pdf). Others are not listed:
 * nothing is assumed about them.
 */
export const RECEIPT_NEEDS_CLIENT_EMAIL = ['ypay'];
/**
 * document_queue.last_error when the studio told us the receipt is in their invoicing service
 * after it didn't answer in time ("It's there"). Nothing is issued again for that payment.
 */
export const RECEIPT_FOUND_IN_PROVIDER = 'studio_found_it_in_invoicing_service';
/** document_queue statuses that hold the one receipt a payment may get. */
export const RECEIPT_QUEUE_HOLDS = ['pending', 'processing', 'unsure'];
function latestSaleRow(rows) {
    const sale = (rows ?? []).filter((r) => r.document_kind === 'sale');
    return sale.sort((a, b) => b.created_at.localeCompare(a.created_at))[0] ?? null;
}
/** Pure: what the receipt box shows for this payment. */
export function receiptBox(payment, ctx) {
    if (payment.external_document_id || payment.external_document_number) {
        const via = payment.document_sent_via;
        return {
            state: 'made',
            number: payment.external_document_number ?? null,
            url: payment.invoice_url ?? null,
            canOpen: Boolean(payment.document_pdf_path || payment.invoice_url),
            sentAt: payment.document_sent_at ?? null,
            sentVia: via === 'email' || via === 'whatsapp' ? via : null,
        };
    }
    if (payment.charge_type === 'refund')
        return { state: 'hidden' };
    if (payment.status !== 'succeeded' && payment.status !== 'partially_refunded')
        return { state: 'hidden' };
    const latest = latestSaleRow(payment.document_queue);
    if (latest?.status === 'pending' || latest?.status === 'processing')
        return { state: 'making' };
    if (latest?.status === 'unsure')
        return { state: 'unsure' };
    if (latest?.status === 'not_issued' && latest.last_error === RECEIPT_FOUND_IN_PROVIDER) {
        return { state: 'made_in_provider' };
    }
    // Only money the studio recorded (cash, bank transfer, Bit): a card payment's document comes
    // with the charge. And only where the invoicing service can issue it from OpalSwift.
    if (payment.provider !== 'manual' || !isManualPaymentMethod(payment.payment_method))
        return { state: 'hidden' };
    const route = documentRouteFor({
        invoicingProvider: ctx.invoicingProvider,
        paymentProvider: payment.provider,
        documentKind: 'sale',
    });
    if (route.route !== 'queue')
        return { state: 'hidden' };
    const needsEmail = RECEIPT_NEEDS_CLIENT_EMAIL.includes(ctx.invoicingProvider ?? '') && !(ctx.clientEmail ?? '').trim();
    return { state: 'can_create', needsEmail };
}
/**
 * Pure: an invoicing service's call ended without a clear answer, so it may have made the
 * document. True when there is no HTTP status and no error code (timed out, connection dropped),
 * a gateway timeout (504: the service may still have finished), or a success status with nothing
 * we can read. A clear refusal (an error code, a 4xx) or the service saying it is down (500, 502,
 * 503) means nothing was made, so trying again later is safe.
 */
export function invoicingOutcomeUnknown(input) {
    if (input.code !== undefined && input.code !== null && Number.isFinite(input.code))
        return false;
    const status = input.httpStatus;
    if (status === undefined || status === null)
        return true;
    if (status === 504)
        return true;
    return status >= 200 && status < 300;
}
