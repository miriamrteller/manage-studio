/**
 * How clients pay the studio directly (owner, 22 Nov 2026; every checkout since 23 Nov).
 *
 * The studio switches on the ways it takes on Settings > Online payments
 * (tenant_pay_ways, every checkout): Bit (with its Bit phone), bank transfer (with its details),
 * cash and cheque (each with optional instructions, e.g. "Pay at the studio"). Card is its
 * own switch (card_payments). Clients see only the ways that are on, on the order's payment
 * page and in the emails. None on: null, and the standard "Pay the studio directly" wording
 * stays. Wording only: it never stops an order. Plain text; the page and the email escape it.
 */
import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";
import {
  payDirectFromSettings,
  type PayDirect,
  type PayDirectMethod,
  type PayDirectSettingsRow,
} from "../email-dist/paymentMethods.js";
import type { Language } from "../email-dist/i18n/languages.js";

export const PAY_DIRECT_COLUMNS =
  "accepts_bit, bit_phone, accepts_bank, bank_details, accepts_cash, cash_instructions, accepts_cheque, cheque_instructions";

/**
 * The studio's pay-direct ways, read fresh for a page or an email. Studio-wide since 23 Nov
 * 2026 (tenant_pay_ways): the same ways for every checkout, not only the photo shop.
 */
export async function studioPayDirect(service: SupabaseClient, tenantId: string): Promise<PayDirect | null> {
  const { data } = await service
    .from("tenant_pay_ways")
    .select(PAY_DIRECT_COLUMNS)
    .eq("tenant_id", tenantId)
    .maybeSingle();
  return payDirectFromSettings(data as PayDirectSettingsRow | null);
}

const BY: Record<Language, Record<PayDirectMethod, string>> = {
  en: { bit: "by Bit", bank: "by bank transfer", cash: "in cash", cheque: "by cheque" },
  he: { bit: "בביט", bank: "בהעברה בנקאית", cash: "במזומן", cheque: "בצ'ק" },
};

/** Pure: "by Bit, by bank transfer or in cash" (he: "בביט, בהעברה בנקאית או במזומן"). */
export function payDirectHow(language: Language, methods: readonly PayDirectMethod[]): string {
  const parts = methods.map((m) => BY[language][m]);
  if (parts.length <= 1) return parts[0] ?? "";
  const or = language === "he" ? " או " : " or ";
  return `${parts.slice(0, -1).join(", ")}${or}${parts[parts.length - 1]}`;
}

/** Pure: each way with its details, one paragraph each, for emails. */
export function payDirectWaysText(language: Language, pay: PayDirect | null): string {
  if (!pay) return "";
  return pay.ways
    .map((w) => {
      const by = BY[language][w.method];
      const head = language === "he" ? `• ${by}` : `• ${by.charAt(0).toUpperCase()}${by.slice(1)}`;
      if (!w.details) return head;
      if (w.method === "bit") return language === "he" ? `${head} למספר ${w.details}` : `${head} to ${w.details}`;
      return `${head}:\n${w.details}`;
    })
    .join("\n\n");
}
