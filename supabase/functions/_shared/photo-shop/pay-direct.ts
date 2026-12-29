/**
 * How clients pay the studio directly (owner, 22 Nov 2026; every checkout since 23 Nov).
 *
 * The studio switches on the ways it takes on Settings > Online payments
 * (tenant_pay_ways, every checkout): Bit (with its Bit phone), PayPal (its PayPal.Me name), bank transfer (with its details),
 * cash and cheque (each with optional instructions, e.g. "Pay at the studio"). Card is its
 * own switch (card_payments). Clients see only the ways that are on, on the order's payment
 * page and in the emails. None on: null, and the standard "Pay the studio directly" wording
 * stays. Wording only: it never stops an order. Plain text; the page and the email escape it.
 */
import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";
import {
  isOwnWayMethod,
  ownWayName,
  PAY_WAYS_COLUMNS,
  payDirectFromSettings,
  payPalMeText,
  type PayDirect,
  type PayDirectMethod,
  type PayDirectSettingsRow,
  type PayDirectWay,
} from "../email-dist/paymentMethods.js";
import type { Language } from "../email-dist/i18n/languages.js";
import { copy } from "../email-dist/i18n/copy.js";

/** The same columns as the app reads (one list, in packages/shared). */
export const PAY_DIRECT_COLUMNS = PAY_WAYS_COLUMNS;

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

/** Pure: "by Bit" for one way; a studio's own way by its name ("by Zelle"), "another way" once it is gone. */
export function payDirectBy(language: Language, method: PayDirectMethod, ways?: readonly PayDirectWay[] | null): string {
  if (isOwnWayMethod(method)) {
    const name = ownWayName(method, ways);
    return name ? copy(language, "pay_direct.by_own", { name }) : copy(language, "pay_direct.by_own_gone");
  }
  return copy(language, `pay_direct.by_${method}`);
}

/** Pure: "by Bit, by bank transfer or in cash" (pay_direct.by_* in the translation files). */
export function payDirectHow(
  language: Language,
  methods: readonly PayDirectMethod[],
  ways?: readonly PayDirectWay[] | null,
): string {
  const parts = methods.map((m) => payDirectBy(language, m, ways));
  if (parts.length <= 1) return parts[0] ?? "";
  return copy(language, "pay_direct.or_join", { rest: parts.slice(0, -1).join(", "), last: parts[parts.length - 1] });
}

/** Pure: each way with its details, one paragraph each, for emails. */
export function payDirectWaysText(language: Language, pay: PayDirect | null): string {
  if (!pay) return "";
  return pay.ways
    .map((w) => {
      const way = isOwnWayMethod(w.method)
        ? copy(language, "pay_direct.way_own", { name: w.name ?? "" })
        : copy(language, `pay_direct.way_${w.method}`);
      if (!w.details) return `• ${way}`;
      if (w.method === "bit") return `• ${copy(language, "pay_direct.way_bit_to", { way, details: w.details })}`;
      if (w.method === "paypal") return `• ${way}: ${payPalMeText(w.details)}`;
      return `• ${way}:\n${w.details}`;
    })
    .join("\n\n");
}
