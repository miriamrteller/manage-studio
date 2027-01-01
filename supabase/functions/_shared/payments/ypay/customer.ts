/**
 * Resolves payer contact details for a YPay charge.
 *
 * YPay's /payment `contact` requires email + name (both mandatory). Details come from
 * the billing account's contact person.
 *
 * SCHEMA WART (shared with Invoice4U): the payer phone lives in
 * people.emergency_contact_phone — for a guardian record that column holds their own
 * number (guest_enrolment_create_family writes it there). `people` has no dedicated
 * phone column. Kept YPay-local so providers stay decoupled.
 */
import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";
import { receiptLanguageChoiceForCharge } from "../../no-receipts.ts";
import { receiptDetailsForCharge } from "../../receipt-details.ts";

export type YpayCustomer = {
  name: string;
  email: string;
  phone: string | null;
  businessId: string | null;
  /** What goes under their name on the receipt. */
  address: string | null;
  /** The studio ticked "No receipts sent, and no sign-in, for this client": YPay must not email them. */
  noReceipts: boolean;
  /** The receipt language chosen for this client or their parent. */
  receiptLanguage: string | null;
};

export async function resolveYpayCustomer(
  service: SupabaseClient,
  billingAccountId: string,
): Promise<YpayCustomer> {
  const { data: billingAccount, error: billingError } = await service
    .from("billing_accounts")
    .select("tenant_id, person_id, account_id, business_name, business_tax_id")
    .eq("id", billingAccountId)
    .single();

  if (billingError || !billingAccount) {
    throw new Error(`YPay: billing account ${billingAccountId} not found`);
  }

  let personId = billingAccount.person_id as string | null;
  if (!personId && billingAccount.account_id) {
    const { data: account, error: accountError } = await service
      .from("accounts")
      .select("person_id")
      .eq("id", billingAccount.account_id as string)
      .eq("tenant_id", billingAccount.tenant_id as string)
      .single();
    if (accountError) throw new Error(`YPay: account for billing account ${billingAccountId} could not be read: ${accountError.message}`);
    personId = (account?.person_id as string | null) ?? null;
  }

  if (!personId) {
    throw new Error(`YPay: billing account ${billingAccountId} resolves to no contact person`);
  }

  const { data: person, error: personError } = await service
    .from("people")
    .select("name, email, emergency_contact_phone, no_receipts_or_sign_in")
    .eq("id", personId)
    .single();

  if (personError || !person) {
    throw new Error(`YPay: contact person ${personId} not found`);
  }

  const name =
    (billingAccount.business_name as string | null)?.trim() ||
    (person.name as string | null)?.trim();
  const email = (person.email as string | null)?.trim();

  if (!name) throw new Error(`YPay: contact person ${personId} has no name`);
  if (!email) throw new Error(`YPay: contact person ${personId} has no email (required by YPay)`);

  const details = await receiptDetailsForCharge(service, { tenantId: billingAccount.tenant_id as string, personId });
  return {
    name,
    email,
    // Emptied by the studio is left off; only details that couldn't be read fall back.
    phone: details ? details.phone : (person.emergency_contact_phone as string | null)?.trim() || null,
    businessId: details ? details.taxNumber : (billingAccount.business_tax_id as string | null)?.trim() || null,
    address: details?.address ?? null,
    noReceipts: person.no_receipts_or_sign_in === true,
    receiptLanguage: await receiptLanguageChoiceForCharge(service, personId),
  };
}
