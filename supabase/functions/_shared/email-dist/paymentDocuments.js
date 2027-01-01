/* @ts-self-types="./paymentDocuments.d.ts" */
/**
 * document_queue.last_error when the studio told us a document (a receipt or a refund's credit
 * document) is in their invoicing service after it didn't answer in time ("It's there").
 * Nothing is issued again for that payment.
 */
export const RECEIPT_FOUND_IN_PROVIDER = 'studio_found_it_in_invoicing_service';
/** The one rule for "the studio found it in their invoicing service", for sales and refunds alike. */
export function isFoundInProvider(row) {
    return row?.status === 'not_issued' && row.last_error === RECEIPT_FOUND_IN_PROVIDER;
}
export function paymentDocumentStatus(row, tenant) {
    if (row.external_document_id || row.external_document_number) {
        return {
            issued: true,
            kind: row.issued_document_kind ?? null,
            number: row.external_document_number ?? null,
            url: row.invoice_url ?? null,
        };
    }
    if (row.status === 'pending' || row.status === 'failed') {
        return { issued: false, reason: 'not_paid' };
    }
    const latest = [...(row.document_queue ?? [])].sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
    if (latest) {
        if (latest.status === 'pending' || latest.status === 'processing')
            return { issued: false, reason: 'pending' };
        if (latest.status === 'dead')
            return { issued: false, reason: 'failed' };
        if (isFoundInProvider(latest))
            return { issued: false, reason: 'made_in_provider' };
        if (latest.status === 'not_issued')
            return { issued: false, reason: 'not_issued' };
    }
    if (!tenant?.invoicing_provider || tenant.invoicing_provider === 'none') {
        return { issued: false, reason: 'no_invoicing' };
    }
    if (row.charge_type === 'refund' && row.provider === 'ypay') {
        return { issued: false, reason: 'refund_in_provider' };
    }
    return { issued: false, reason: 'missing' };
}
