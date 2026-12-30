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
      return {
        subject: `${name}: its Takbull account is paid for, not finished`,
        lines: [`OpalSwift paid for ${name}'s Takbull account, and its set-up stopped half way.`, "Ask Takbull's support to finish it, then email the studio: it was told you would. It can't try again for 3 days, so nothing is paid twice.", id],
      };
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
  // A name we can't read must not stop the email.
  const { data, error } = await service.from("tenants").select("name").eq("id", a.tenantId).maybeSingle();
  if (error) console.error("card accounts: the studio's name couldn't be read", error.message);
  await sendCardAccountEmail(a.kind, (data?.name as string | undefined) ?? "", a.merchantId);
}

/**
 * The daily run (settle_card_accounts): card payments switch off for a studio whose plan ended, and
 * OpalSwift is told who to stop or start paying for, and which openings nobody finished. A stop or
 * resume is told again every day until its email went. One that fails doesn't stop the others.
 */
export async function settleCardAccounts(
  service: SupabaseClient,
  send: typeof sendCardAccountEmail = sendCardAccountEmail,
): Promise<{ stopped: number; resumed: number; unclear: number }> {
  const { data, error } = await service.rpc("settle_card_accounts");
  if (error) throw error;
  const counts = { stopped: 0, resumed: 0, unclear: 0 };
  for (const row of (data ?? []) as Array<{ tenant_id: string; name: string | null; merchant_id: string | null; change: string }>) {
    const kind = row.change === "resume" ? "resume" : row.change === "stop" ? "stop" : "payment_unclear";
    try {
      await send(kind, row.name ?? "", row.merchant_id);
      if (kind === "payment_unclear") {
        counts.unclear++;
        continue;
      }
      const { error: notSaved } = await service.from("tenants").update({ card_account_notice: null }).eq("id", row.tenant_id).eq("card_account_notice", kind);
      if (notSaved) throw new Error(notSaved.message);
      if (kind === "stop") counts.stopped++;
      else counts.resumed++;
    } catch (err) {
      console.error(`card accounts: "${kind}" not finished for account ${row.merchant_id ?? "?"}, tried again tomorrow`, err);
    }
  }
  return counts;
}
