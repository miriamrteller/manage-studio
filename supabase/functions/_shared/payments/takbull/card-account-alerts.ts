import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";
import { sendHtmlEmail } from "../../email-client.ts";
import type { AccountAlert } from "./open-account.ts";

/**
 * Studio card accounts OpalSwift pays for: what OpalSwift's own inbox (SUPPORT_EMAIL) is told, so
 * no account is paid for without anyone knowing. Studio name and account id only.
 */
export type CardAccountEvent = AccountAlert["kind"] | "stop" | "resume";

/** Pure: the subject and lines of the email. */
export function cardAccountEmail(kind: CardAccountEvent, studioName: string, merchantId?: string | null): { subject: string; lines: string[] } {
  const name = studioName || "A studio";
  const id = merchantId ? `Takbull account: ${merchantId}` : "Takbull account id: not given";
  switch (kind) {
    case "opened":
      return { subject: `${name} opened its Takbull account`, lines: [`${name} opened its Takbull account. OpalSwift's card pays for it from today.`, id] };
    case "clearing_failed":
      return {
        subject: `${name}: Takbull has to finish the card part`,
        lines: [`${name}'s Takbull account is open and makes receipts, but the UPay card part didn't finish.`, "Takbull's support finishes it: send them the account id.", id],
      };
    case "unfinished":
    case "no_keys":
    case "not_saved":
      return {
        subject: `${name}: its Takbull account needs a hand`,
        lines: [`Takbull may have opened and charged for ${name}'s account, but it isn't connected to OpalSwift.`, "Ask Takbull's support about it before the studio tries again.", id],
      };
    case "payment_unclear":
      return {
        subject: `${name}: Takbull can't confirm a payment`,
        lines: [`Takbull couldn't confirm whether OpalSwift paid for ${name}'s account. Ask its support.`, "The studio was asked not to try again, and told you'll email it once this is clear. It can't try again for 3 days, so nothing is paid twice.", id],
      };
    case "not_set_up":
      return {
        subject: `${name} tried to open its card account, and couldn't`,
        lines: [`${name} filled in its details, but OpalSwift has no Takbull package or keys saved. Nothing was sent or charged.`, "Add them in Platform, Billing, then email the studio that it can try again: it was told you would."],
      };
    case "stop":
      return {
        subject: `Stop paying for ${name}'s Takbull account`,
        lines: [`${name} has no paid plan any more, so its card payments in OpalSwift are off from today.`, "Stop OpalSwift's monthly payment for this account in Takbull. The account itself belongs to the studio.", id],
      };
    case "resume":
      return {
        subject: `${name} is back on a plan: its Takbull account`,
        lines: [`${name} is on a plan again. If you stopped OpalSwift's monthly payment for its account in Takbull, start it again.`, "The studio turns card payments back on in Settings, Payments.", id],
      };
  }
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] as string);

export async function sendCardAccountEmail(kind: CardAccountEvent, studioName: string, merchantId?: string | null): Promise<void> {
  const from = Deno.env.get("NOTIFICATION_FROM_EMAIL")?.trim();
  const to = Deno.env.get("SUPPORT_EMAIL")?.trim() || "support@opalswift.com";
  if (!from) throw new Error("NOTIFICATION_FROM_EMAIL is not set");
  const { subject, lines } = cardAccountEmail(kind, studioName, merchantId);
  await sendHtmlEmail({ to, from, subject, html: lines.map((l) => `<p>${esc(l)}</p>`).join(""), text: lines.join("\n") });
}

export async function alertCardAccount(service: SupabaseClient, a: AccountAlert): Promise<void> {
  const { data } = await service.from("tenants").select("name").eq("id", a.tenantId).maybeSingle();
  await sendCardAccountEmail(a.kind, (data?.name as string | undefined) ?? "", a.merchantId);
}

/**
 * The daily run: accounts whose payer changed (settle_card_accounts switches card payments off for
 * a studio whose plan ended). One email each; one that fails doesn't stop the others.
 */
export async function settleCardAccounts(
  service: SupabaseClient,
  send: typeof sendCardAccountEmail = sendCardAccountEmail,
): Promise<{ stopped: number; resumed: number }> {
  const { data, error } = await service.rpc("settle_card_accounts");
  if (error) throw error;
  const counts = { stopped: 0, resumed: 0 };
  for (const row of (data ?? []) as Array<{ name: string | null; merchant_id: string | null; change: string }>) {
    const kind = row.change === "resume" ? "resume" : "stop";
    if (kind === "stop") counts.stopped++;
    else counts.resumed++;
    try {
      await send(kind, row.name ?? "", row.merchant_id);
    } catch (err) {
      console.error(`card accounts: "${kind}" email failed for account ${row.merchant_id ?? "?"}`, err);
    }
  }
  return counts;
}
