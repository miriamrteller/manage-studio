/**
 * "No receipts sent, and no sign-in, for this client" (owner, 29 Dec 2026): the studio ticks it on the
 * client's page or on an imported payment (people.no_receipts_or_sign_in). A ticked client gets
 * no email or link about a receipt and can't sign in to the studio's page. Payment links, quote
 * links and booking emails still work: they aren't about receipts.
 *
 * Every place that would send a receipt or open a sign-in asks here
 * (no-receipts-guard.test.ts), so a new one can't forget it.
 */
import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";

/** For ilike: match the email literally (no % or _ wildcards). */
function literal(value: string): string {
  return value.replace(/[\\%_]/g, (c) => `\\${c}`);
}

/** Whether the client with this email at this studio is ticked. Throws when it can't be read. */
export async function signInIsOffFor(
  service: SupabaseClient,
  params: { tenantId: string; email: string },
): Promise<boolean> {
  const email = params.email.trim().toLowerCase();
  if (!email || !params.tenantId) return false;
  const { data, error } = await service
    .from("people")
    .select("id, no_receipts_or_sign_in")
    .eq("tenant_id", params.tenantId)
    .ilike("email", literal(email));
  if (error) throw error;
  return ((data ?? []) as Array<{ no_receipts_or_sign_in?: boolean | null }>).some((p) => p.no_receipts_or_sign_in === true);
}

/**
 * This client, and the parent who holds their family account when that is someone else: a child's page
 * saves the parent's choices, whose email it shows. Throws when it can't be read.
 */
export async function clientAndHolder(
  service: SupabaseClient,
  personId: string,
  columns: "no_receipts_or_sign_in" | "receipt_language",
): Promise<Array<Record<string, unknown>>> {
  const read = async (id: string) => {
    const { data, error } = await service.from("people").select(`id, account_id, ${columns}`).eq("id", id).maybeSingle();
    if (error) throw error;
    return data as unknown as Record<string, unknown> | null;
  };
  const person = await read(personId);
  if (!person) return [];
  if (!person.account_id) return [person];
  const { data: account, error } = await service.from("accounts").select("person_id").eq("id", person.account_id as string).maybeSingle();
  if (error) throw error;
  const holderId = (account?.person_id as string | null | undefined) ?? null;
  const holder = holderId && holderId !== personId ? await read(holderId) : null;
  return holder ? [person, holder] : [person];
}

/** Whether this client is ticked, or their parent is. Throws when it can't be read: nothing is sent on a guess. */
export async function getsNoReceipts(service: SupabaseClient, personId: string | null | undefined): Promise<boolean> {
  if (!personId) return false;
  return (await clientAndHolder(service, personId, "no_receipts_or_sign_in")).some((p) => p.no_receipts_or_sign_in === true);
}

/** The receipt language chosen on this client's page (for a child, the parent's); null: the studio's. Throws when it can't be read. */
export async function receiptLanguageChoiceOf(service: SupabaseClient, personId: string | null | undefined): Promise<string | null> {
  if (!personId) return null;
  const chosen = (await clientAndHolder(service, personId, "receipt_language")).at(-1);
  return (chosen?.receipt_language as string | undefined) ?? null;
}

/** The same as a card is charged: nothing may block a payment, so when it can't be read the studio's language is used. */
export async function receiptLanguageChoiceForCharge(service: SupabaseClient, personId: string | null | undefined): Promise<string | null> {
  try {
    return await receiptLanguageChoiceOf(service, personId);
  } catch (err) {
    console.error("[receipt-language] could not be read, the studio's is used", personId, err);
    return null;
  }
}

/** Emails that let someone sign in to a studio's page. */
const SIGN_IN_ACTIONS = new Set(["magiclink", "signup", "recovery"]);

/**
 * send-auth-email: whether this sign-in email must not go out, because the studio ticked the
 * client. The studio's own people (admins, staff, OpalSwift) always get theirs. The page that
 * asked says "check your email" as it does for anyone, so it never shows who is ticked. A failed
 * read lets the email go: it must never stop a whole studio signing in, and the app itself
 * still turns a ticked client away (get_my_profile's sign_in_off).
 */
export async function signInEmailIsOff(
  service: SupabaseClient,
  params: { action: string; tenantId: string; email: string; userId?: string | null },
): Promise<boolean> {
  if (!SIGN_IN_ACTIONS.has(params.action) || !params.tenantId) return false;
  try {
    if (!(await signInIsOffFor(service, params))) return false;
    if (!params.userId) return true;
    const { data } = await service.from("user_profiles").select("role").eq("id", params.userId).maybeSingle();
    const roles = Array.isArray(data?.role) ? (data.role as string[]) : [];
    return !roles.some((r) => r === "tenant_admin" || r === "super_admin" || r === "staff");
  } catch (err) {
    console.error("[no-receipts] could not read the client:", err instanceof Error ? err.message : err);
    return false;
  }
}
