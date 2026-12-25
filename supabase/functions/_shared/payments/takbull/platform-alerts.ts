import { sendHtmlEmail } from "../../email-client.ts";
import type { RefundAlert } from "./platform-card-check.ts";

/**
 * Tells OpalSwift (SUPPORT_EMAIL) that a ₪1 card-check refund failed, so someone can refund it
 * by hand if the retries don't. Studio and check ids only: no card or personal details.
 */
export const alertCardCheckRefundFailed: RefundAlert = async ({ tenantId, checkId, attempts, message, final }) => {
  const from = Deno.env.get("NOTIFICATION_FROM_EMAIL")?.trim();
  const to = Deno.env.get("SUPPORT_EMAIL")?.trim() || "support@opalswift.com";
  if (!from) {
    console.error("card check refund alert: NOTIFICATION_FROM_EMAIL is not set");
    return;
  }
  const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] as string);
  const subject = final
    ? `Card check refund failed ${attempts} times: refund it by hand`
    : `Card check refund failed (try ${attempts}); it will be tried again tomorrow`;
  const html = `<p>The ₪1 card check for a studio's OpalSwift plan was not refunded.</p>`
    + `<ul><li>Studio id: ${esc(tenantId)}</li><li>Card check id: ${esc(checkId)}</li><li>Tries: ${attempts}</li><li>Answer: ${esc(message)}</li></ul>`
    + (final ? `<p>No more automatic tries. Refund it in OpalSwift's Takbull account.</p>` : "");
  await sendHtmlEmail({ to, from, subject, html });
};
