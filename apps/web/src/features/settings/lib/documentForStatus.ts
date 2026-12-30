/**
 * Pure: does this business status issue a receipt rather than a tax invoice-receipt? Exempt dealers
 * and studios not yet registered do; licensed dealers and companies don't. Unknown: no.
 * Same mapping as private.green_invoice_type_for_status in the database. [[ACCOUNTANT: confirm]]
 */
export function statusIssuesReceipt(businessStatus: string | null | undefined): boolean {
  return businessStatus === 'osek_patur' || businessStatus === 'not_registered';
}
