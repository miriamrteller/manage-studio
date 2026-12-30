import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";
import { mustRead } from "../../edge-runtime/must-read.ts";
import { receiptLanguageChoiceForCharge } from "../../no-receipts.ts";
import { receiptDetailsForCharge } from "../../receipt-details.ts";

export interface TakbullPayer {
  name: string;
  email: string | null;
  phone: string | null;
  identityNumber: string | null;
  address?: string | null;
}

/** The payer on the order: the billing account's contact person (name, email, phone, ID). */
export async function loadPayer(service: SupabaseClient, billingAccountId: string): Promise<TakbullPayer & { receiptLanguage: string | null }> {
  const account = mustRead(
    await service
      .from("billing_accounts")
      .select("tenant_id, person_id, account_id, business_tax_id")
      .eq("id", billingAccountId)
      .maybeSingle(),
    "the billing account",
  );
  let personId = (account?.person_id as string | null) ?? null;
  if (!personId && account?.account_id) {
    const acc = mustRead(
      await service.from("accounts").select("person_id").eq("id", account.account_id as string).maybeSingle(),
      "the family account",
    );
    personId = (acc?.person_id as string | null) ?? null;
  }
  if (!personId) throw new Error(`Takbull: billing account ${billingAccountId} has no contact person`);
  const person = mustRead(
    await service
      .from("people")
      .select("name, email, emergency_contact_phone, no_receipts_or_sign_in")
      .eq("id", personId)
      .maybeSingle(),
    "the person who pays",
  );
  const details = await receiptDetailsForCharge(service, { tenantId: account?.tenant_id as string, personId });
  return {
    name: (person?.name as string | null)?.trim() || "Client",
    // Takbull emails the document to the address on the order and has no switch for it, so a
    // client who gets no receipts goes without one (the email is optional there).
    email: person?.no_receipts_or_sign_in === true ? null : (person?.email as string | null)?.trim() || null,
    // people has no own phone column: a guardian's number lives in emergency_contact_phone.
    phone: details ? details.phone : (person?.emergency_contact_phone as string | null)?.trim() || null,
    identityNumber: details ? details.taxNumber : (account?.business_tax_id as string | null)?.trim() || null,
    address: details?.address ?? null,
    receiptLanguage: await receiptLanguageChoiceForCharge(service, personId),
  };
}
