import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";
import type { TakbullApi, TakbullChargeTokenRequest } from "./client.ts";
import { takbullApiForPlatform } from "./index.ts";
import { helpPartLine, loadStudioPayer } from "./platform-billing.ts";
import { FAILED_ORDER_STATUSES } from "./platform-billing-charge.ts";
import { takbullTokenOutcome } from "./client.ts";
import type { TakbullIpn } from "./ipn.ts";
import { takbullOrderIsOurs, takbullOutcome } from "./process-ipn.ts";
import { recordHqPayment, recordHqRefund } from "./platform-hq-ledger.ts";
import { minorToMajor } from "../../email-dist/money.js";
import { formatCurrency, formatDate, localeFor } from "../../email-dist/format.js";
import type { Language } from "../../email-dist/i18n/languages.js";
import { copy, copyIn } from "../../email-dist/i18n/copy.js";
import {
  PLATFORM_HELP_PART_AGOROT,
  PLATFORM_PRICES_LIVE,
  SETUP_FEE_AGOROT,
  SETUP_OFFER_DAYS,
  SETUP_OFFER_EMAILS_ON,
  SETUP_OFFER_GAP_DAYS,
  SETUP_OFFER_PLACES,
  SETUP_OFFER_PRICE_AGOROT,
  helpPartsChargeAgorot,
  isLivePrice,
  parseHelpParts,
  setupChargeAgorot,
  setupOfferChargeAgorot,
  type HelpPart,
  type SetupOfferChoice,
} from "../../email-dist/platformPlan.js";
import { STUDIO_TIME_ZONE } from "../../email-dist/studioTime.js";
import { OPALSWIFT_CONTACT_EMAIL, OPALSWIFT_FAQ_URL } from "../../email-dist/poweredBy.js";

/**
 * The set-up offer (owner, 23 Dec 2026). After a studio's first real plan payment, the first
 * SETUP_OFFER_PLACES paying studios get an email offering set-up for SETUP_OFFER_PRICE_AGOROT,
 * open for SETUP_OFFER_DAYS, one at a time and one a week (SETUP_OFFER_GAP_DAYS; assign_setup_offers
 * picks them, race-safe). Accept opens a page
 * with the price and what's included; it charges the saved card only when Pay is pressed.
 * No thanks is one press, with an optional "Did you manage on your own?". A declined or expired
 * place passes to the next paying studio. The price buys the full set-up or help with one part,
 * whichever the studio picks on the page. A studio that already paid the full set-up, or for help
 * with a part, gets the difference refunded instead (retried daily, OpalSwift alerted when it fails).
 * OpalSwift (SUPPORT_EMAIL) is emailed on accept, decline, payment and refund.
 * Never mentioned on the website, the terms or the payment page. While SETUP_FOR_SALE is off it is
 * the only way to buy a session.
 */
export const SETUP_OFFER_ORDER_PREFIX = "so_";
export const HELP_PURCHASE_ORDER_PREFIX = "hp_";
const HELP_PART_NAMES: Record<HelpPart, string> = {
  cards: "card payments",
  data: "moving data in",
  offer: "what they offer and prices",
};
export const SETUP_PURCHASE_ORDER_PREFIX = "sp_";
export const SETUP_REFUND_MAX_ATTEMPTS = 5;

export interface SetupOfferRow {
  id: string;
  tenant_id: string;
  kind: "offer" | "refund";
  status: "open" | "accepted" | "paid" | "declined" | "expired";
  first_payment_id: string | null;
  price_agorot: number;
  expires_at: string | null;
  charge_status: "none" | "pending" | "succeeded" | "failed";
  refund_agorot: number | null;
  refund_status: "none" | "refunded" | "failed";
  refund_attempts: number;
  managed_alone: boolean | null;
  /** The part the offer paid for; null is the full set-up. */
  chosen_part: HelpPart | null;
}
const COLS = "id, tenant_id, kind, status, first_payment_id, price_agorot, expires_at, charge_status, refund_agorot, refund_status, refund_attempts, managed_alone, chosen_part";

export type OwnerEvent =
  | { type: "accepted"; tenantId: string }
  | { type: "declined"; tenantId: string; managedAlone: boolean | null }
  | { type: "paid"; tenantId: string; amountAgorot: number; choice: SetupOfferChoice }
  | { type: "charge_unclear"; tenantId: string; message: string }
  | { type: "refunded"; tenantId: string; amountAgorot: number }
  | { type: "refund_failed"; tenantId: string; amountAgorot: number; attempts: number; message: string; final: boolean }
  | { type: "setup_paid_with_plan"; tenantId: string; amountAgorot: number }
  | { type: "setup_bought_later"; tenantId: string; amountAgorot: number }
  | { type: "help_paid"; tenantId: string; parts: HelpPart[]; later: boolean };

export interface SetupOfferDeps {
  /** Tests only: a fake Takbull (live uses HQ's own keys). */
  api?: TakbullApi;
  /** Tests only: the current time. */
  now?: () => Date;
  /** Emails the studio's admins the offer (or the refund notice) for this row. */
  sendOffer?: (row: SetupOfferRow) => Promise<void>;
  /** Emails OpalSwift. */
  notifyOwner?: (event: OwnerEvent) => Promise<void>;
  /** Tests only: run the offer as if SETUP_OFFER_EMAILS_ON were on. */
  offersOn?: boolean;
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] as string);

/** Pure: the email to a studio's admin, in their language. */
export function setupOfferEmail(input: {
  kind: "offer" | "refund";
  language: Language;
  studioName: string;
  expiresAt: string | null;
  refundAgorot: number | null;
  /** Refund notice only: the part they paid for (null: the full set-up). */
  chosenPart?: HelpPart | null;
  pageUrl: string;
  /** The studio's Help page (its own address). */
  helpUrl?: string;
  /** Whether written Help guides exist for this kind of business (only some have them yet). */
  hasGuides?: boolean;
}): { subject: string; html: string } {
  const he = input.language === "he";
  const t = copyIn(input.language);
  const money = (a: number) => formatCurrency(a, "ILS", input.language);
  const price = money(SETUP_OFFER_PRICE_AGOROT);
  const studio = input.studioName;
  const p = (l: string) => `<p>${esc(l)}</p>`;
  const list = (items: string[]) => `<ul>${items.map((i) => `<li style="margin-bottom:6px">${i}</li>`).join("")}</ul>`;
  const link = (href: string, text: string) => `<a href="${esc(href)}" style="color:#111827">${esc(text)}</a>`;
  const button = (b: { label: string; href: string; primary: boolean }) =>
    `<a href="${esc(b.href)}" style="display:inline-block;margin:0 8px 8px 0;padding:10px 16px;border-radius:6px;text-decoration:none;`
    + (b.primary ? "background:#111827;color:#ffffff" : "background:#ffffff;color:#111827;border:1px solid #111827")
    + `">${esc(b.label)}</a>`;
  let subject: string;
  let body: string;
  if (input.kind === "refund") {
    const amount = money(input.refundAgorot ?? 0);
    const which = input.chosenPart != null ? "part" : "full";
    const usual = money(which === "part" ? PLATFORM_HELP_PART_AGOROT : SETUP_FEE_AGOROT);
    subject = t(`platform_setup_offer.refund_subject_${which}`, { amount });
    body = p(t(`platform_setup_offer.refund_intro_${which}`, { studio, price, usual })) + p(t("platform_setup_offer.refund_body", { amount }));
  } else {
    // Free help first, the paid call last and optional (owner, 23 Dec 2026). No number of places.
    const date = input.expiresAt ? formatDate(input.expiresAt, localeFor(input.language), { timeZone: STUDIO_TIME_ZONE }) : "";
    const helpUrl = input.helpUrl ?? input.pageUrl.replace(/\/admin\/settings\/setup-offer$/, "/admin/help");
    subject = t("platform_setup_offer.offer_subject");
    const base = input.pageUrl;
    body = p(t("platform_setup_offer.offer_intro", { studio }))
      + list([
        link(helpUrl, t(input.hasGuides === false ? "platform_setup_offer.help_ask" : "platform_setup_offer.help_guides")),
        link(OPALSWIFT_FAQ_URL, t("platform_setup_offer.help_faq")),
        // A real link: left as plain text, mail apps make their own from "ל-hello@…", hyphen included.
        esc(t("platform_setup_offer.help_contact", { email: OPALSWIFT_CONTACT_EMAIL }))
          .replace(OPALSWIFT_CONTACT_EMAIL, link(`mailto:${OPALSWIFT_CONTACT_EMAIL}`, OPALSWIFT_CONTACT_EMAIL)),
      ])
      + p(t("platform_setup_offer.offer_paid_intro", { price }))
      + list([esc(t("platform_setup_offer.offer_full")), esc(t("platform_setup_offer.offer_part"))])
      + p(t("platform_setup_offer.offer_pace", { price }))
      + p(t("platform_setup_offer.offer_after", { date }))
      + `<p>${[
        { label: t("platform_setup_offer.offer_accept", { price }), href: `${base}?answer=accept`, primary: true },
        { label: t("platform_setup_offer.offer_decline"), href: `${base}?answer=decline`, primary: false },
      ].map(button).join("")}</p>`;
  }
  const html = `<!doctype html><html dir="${he ? "rtl" : "ltr"}"><body style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5;color:#1f2937">`
    + body
    + `</body></html>`;
  return { subject, html };
}

/** Pure: the email to OpalSwift about one event, in English. */
export function ownerSetupEmail(event: OwnerEvent, studioName: string): { subject: string; text: string } {
  const who = `${studioName || "A studio"} (studio id ${event.tenantId})`;
  const money = (a: number) => formatCurrency(a, "ILS", "en");
  switch (event.type) {
    case "accepted":
      return { subject: `Set-up offer accepted: ${studioName}`, text: `${who} pressed Accept on the set-up offer. They haven't paid yet.` };
    case "declined": {
      const managed = event.managedAlone == null ? "They didn't say whether they managed on their own." : event.managedAlone ? "They said they managed on their own." : "They said they did not manage on their own.";
      return { subject: `Set-up offer declined: ${studioName}`, text: `${who} declined the set-up offer. ${managed} The place passes to the next paying studio.` };
    }
    case "paid":
      return event.choice === "full"
        ? { subject: `Set-up paid: arrange the session with ${studioName}`, text: `${who} paid ${money(event.amountAgorot)} for the full set-up (the offer), and its plan payment went through. Email them to arrange the session. The email promised a time within 2 working days, and a full refund if they change their mind before the call (refund it in OpalSwift's Takbull account).` }
        : { subject: `Help paid: arrange a 30-minute session with ${studioName}`, text: `${who} paid ${money(event.amountAgorot)} for help with ${HELP_PART_NAMES[event.choice]} (the offer), and its plan payment went through. Email them to arrange it. The email promised a time within 2 working days, and a full refund if they change their mind before the call (refund it in OpalSwift's Takbull account).` };
    case "setup_paid_with_plan":
      return { subject: `Set-up paid: arrange the session with ${studioName}`, text: `${who} paid ${money(event.amountAgorot)} for set-up together with its plan. Email them to arrange the session.` };
    case "help_paid": {
      const names = event.parts.map((p) => HELP_PART_NAMES[p]).join(", ");
      return {
        subject: `Help paid: arrange ${event.parts.length === 1 ? "a 30-minute session" : `${event.parts.length} 30-minute sessions`} with ${studioName}`,
        text: `${who} paid for help with ${names}${event.later ? "" : " together with its plan"}. Email them to arrange it.`,
      };
    }
    case "setup_bought_later":
      return { subject: `Set-up paid: arrange the session with ${studioName}`, text: `${who} added set-up to its plan and paid ${money(event.amountAgorot)}. Email them to arrange the session.` };
    case "charge_unclear":
      return { subject: `Set-up payment unclear: check ${studioName}`, text: `${who} pressed Pay for the set-up offer, but Takbull gave no clear answer (${event.message}). It won't be charged again. Check the payment in OpalSwift's Takbull account.` };
    case "refunded":
      return { subject: `Set-up difference refunded: arrange the session with ${studioName}`, text: `${who} had paid the full set-up and took an offer place. ${money(event.amountAgorot)} was refunded. Email them to arrange the session.` };
    case "refund_failed":
      return {
        subject: event.final ? `Set-up refund failed ${event.attempts} times: refund it by hand` : `Set-up refund failed (try ${event.attempts}); it will be tried again tomorrow`,
        text: `${who}: refunding ${money(event.amountAgorot)} of the set-up fee failed (${event.message}).` + (event.final ? " No more automatic tries. Refund it in OpalSwift's Takbull account." : ""),
      };
  }
}

/** Gives free places to the next paying studios, then emails (or refunds) each new one. */
export async function runSetupOffers(service: SupabaseClient, deps: SetupOfferDeps = {}): Promise<{ offered: number; refunds: number }> {
  // Every way a place is given goes through here (the payment notice, the daily run, a place
  // passed on), so this one switch holds them all.
  if (!(deps.offersOn ?? SETUP_OFFER_EMAILS_ON)) return { offered: 0, refunds: 0 };
  const { data, error } = await service.rpc("assign_setup_offers", {
    p_places: SETUP_OFFER_PLACES,
    p_days: SETUP_OFFER_DAYS,
    p_price_agorot: SETUP_OFFER_PRICE_AGOROT,
    p_setup_fee: SETUP_FEE_AGOROT,
    p_part_price: PLATFORM_HELP_PART_AGOROT,
    p_gap_days: SETUP_OFFER_GAP_DAYS,
  });
  if (error) throw new Error(error.message);
  const rows = (data ?? []) as SetupOfferRow[];
  let offered = 0, refunds = 0;
  for (const row of rows) {
    if (row.kind === "refund") {
      refunds += 1;
      await refundSetupDifference(service, row, deps);
    } else {
      offered += 1;
    }
    try {
      await deps.sendOffer?.(row);
      await service.from("platform_setup_offers").update({ email_sent_at: new Date().toISOString() }).eq("id", row.id);
    } catch (err) {
      console.error("setup offer: email failed", row.id, err);
    }
  }
  return { offered, refunds };
}

class NoAutomaticRefund extends Error {}

/** Refunds the difference to a studio that paid the full set-up, or for a help part, with its plan. */
export async function refundSetupDifference(
  service: SupabaseClient,
  row: Pick<SetupOfferRow, "id" | "tenant_id" | "first_payment_id" | "refund_agorot" | "refund_attempts"> & { chosen_part?: HelpPart | null },
  deps: SetupOfferDeps = {},
): Promise<boolean> {
  const attempts = (Number(row.refund_attempts) || 0) + 1;
  const amount = Number(row.refund_agorot) || 0;
  const now = new Date().toISOString();
  try {
    if (amount <= 0) throw new Error("nothing to refund");
    const { data: payment } = row.first_payment_id
      ? await service.from("platform_payments").select("takbull_transaction_id, setup_agorot, help_agorot").eq("id", row.first_payment_id).maybeSingle()
      : { data: null };
    const paid = payment as { takbull_transaction_id?: string | null; setup_agorot?: number | null; help_agorot?: number | null } | null;
    // Set-up or help bought later was charged on the saved card, whose answer names no
    // transaction to refund: OpalSwift refunds that one by hand.
    if (row.chosen_part) {
      if (Number(paid?.help_agorot) < PLATFORM_HELP_PART_AGOROT) throw new NoAutomaticRefund("help was bought after the plan payment");
    } else if (Number(paid?.setup_agorot) + Number(paid?.help_agorot ?? 0) < SETUP_FEE_AGOROT) {
      throw new NoAutomaticRefund("set-up was bought after the plan payment");
    }
    const transaction = paid?.takbull_transaction_id;
    if (!transaction) throw new NoAutomaticRefund("no transaction to refund");
    const api = deps.api ?? (await takbullApiForPlatform(service));
    const answer = await api.refund({
      RefundType: 4,
      RefundAmount: minorToMajor(amount),
      TransactionInternalNumber: transaction,
      Comments: row.chosen_part ? "OpalSwift help with one part: difference refunded" : "OpalSwift set-up: difference refunded",
    });
    if (Number(answer?.internalCode) !== 0) throw new Error(answer?.internalDescription ?? `refund refused (${answer?.internalCode})`);
    await recordHqRefund(service, {
      studioTenantId: row.tenant_id,
      originalRef: transaction,
      amountAgorot: amount,
      refundRef: `refund_setup_${row.id}`,
      description: "OpalSwift set-up: difference refunded",
    });
    await service.from("platform_setup_offers")
      .update({ refund_status: "refunded", refund_attempts: attempts, refund_error: null, refunded_at: now, updated_at: now })
      .eq("id", row.id);
    await deps.notifyOwner?.({ type: "refunded", tenantId: row.tenant_id, amountAgorot: amount }).catch((e) => console.error("setup offer: owner email failed", e));
    return true;
  } catch (err) {
    const message = err instanceof Error ? err.message.slice(0, 300) : "refund failed";
    await service.from("platform_setup_offers")
      .update({
        refund_status: "failed",
        // Nothing to retry: stop the daily tries.
        refund_attempts: err instanceof NoAutomaticRefund ? SETUP_REFUND_MAX_ATTEMPTS : attempts,
        refund_error: message,
        updated_at: now,
      })
      .eq("id", row.id);
    console.error("setup offer: refund failed", row.id, message);
    await deps.notifyOwner?.({
      type: "refund_failed",
      tenantId: row.tenant_id,
      amountAgorot: amount,
      attempts,
      message,
      final: err instanceof NoAutomaticRefund || attempts >= SETUP_REFUND_MAX_ATTEMPTS,
    }).catch((e) => console.error("setup offer: owner email failed", e));
    return false;
  }
}

/** Daily: tries again every refund that failed, up to SETUP_REFUND_MAX_ATTEMPTS. */
export async function retrySetupRefunds(service: SupabaseClient, deps: SetupOfferDeps = {}): Promise<{ refunded: number; failed: number }> {
  const { data } = await service
    .from("platform_setup_offers")
    .select(COLS)
    .eq("kind", "refund")
    .eq("refund_status", "failed")
    .lt("refund_attempts", SETUP_REFUND_MAX_ATTEMPTS);
  let refunded = 0, failed = 0;
  for (const row of (data ?? []) as SetupOfferRow[]) {
    if (await refundSetupDifference(service, row, deps)) refunded += 1;
    else failed += 1;
  }
  return { refunded, failed };
}

async function loadOwnOffer(service: SupabaseClient, tenantId: string): Promise<SetupOfferRow | null> {
  const { data } = await service.from("platform_setup_offers").select(COLS).eq("tenant_id", tenantId).maybeSingle();
  return (data as SetupOfferRow | null) ?? null;
}

function stillOpen(row: SetupOfferRow, now: Date): boolean {
  return row.kind === "offer" && (row.status === "open" || row.status === "accepted")
    && (!row.expires_at || Date.parse(row.expires_at) > now.getTime());
}

export type AnswerResult = { ok: true; status: SetupOfferRow["status"] } | { ok: false; code: "no_offer" | "closed" };

/** Accept (the email's first button): recorded once, OpalSwift told. Nothing is charged. */
export async function acceptSetupOffer(service: SupabaseClient, tenantId: string, deps: SetupOfferDeps = {}): Promise<AnswerResult> {
  const now = (deps.now ?? (() => new Date()))();
  const row = await loadOwnOffer(service, tenantId);
  if (!row) return { ok: false, code: "no_offer" };
  if (row.status === "accepted" || row.status === "paid") return { ok: true, status: row.status };
  if (!stillOpen(row, now)) return { ok: false, code: "closed" };
  const { data: changed } = await service.from("platform_setup_offers")
    .update({ status: "accepted", accepted_at: now.toISOString(), updated_at: now.toISOString() })
    .eq("id", row.id).eq("status", "open").select("id").maybeSingle();
  if (changed) await deps.notifyOwner?.({ type: "accepted", tenantId }).catch((e) => console.error("setup offer: owner email failed", e));
  return { ok: true, status: "accepted" };
}

/**
 * No thanks: one press. `managedAlone` is the optional answer, which may also come after the
 * decline. The place is free for the next paying studio straight away.
 */
export async function declineSetupOffer(
  service: SupabaseClient,
  tenantId: string,
  managedAlone: boolean | null,
  deps: SetupOfferDeps = {},
): Promise<AnswerResult> {
  const now = (deps.now ?? (() => new Date()))();
  const row = await loadOwnOffer(service, tenantId);
  if (!row) return { ok: false, code: "no_offer" };
  if (row.status === "declined") {
    if (managedAlone != null && row.managed_alone !== managedAlone) {
      await service.from("platform_setup_offers").update({ managed_alone: managedAlone, updated_at: now.toISOString() }).eq("id", row.id);
      await deps.notifyOwner?.({ type: "declined", tenantId, managedAlone }).catch((e) => console.error("setup offer: owner email failed", e));
    }
    return { ok: true, status: "declined" };
  }
  if (!stillOpen(row, now) || row.charge_status === "pending" || row.charge_status === "succeeded") return { ok: false, code: "closed" };
  const { data: changed } = await service.from("platform_setup_offers")
    .update({ status: "declined", answered_at: now.toISOString(), managed_alone: managedAlone, updated_at: now.toISOString() })
    .eq("id", row.id).in("status", ["open", "accepted"]).select("id").maybeSingle();
  if (changed) {
    await deps.notifyOwner?.({ type: "declined", tenantId, managedAlone }).catch((e) => console.error("setup offer: owner email failed", e));
    await runSetupOffers(service, deps).catch((e) => console.error("setup offer: passing the place on failed", e));
  }
  return { ok: true, status: "declined" };
}

type ChargeOutcome = { result: "paid"; orderRef: string | null; documentId: string | null } | { result: "declined"; message: string } | { result: "unclear"; message: string };

/** Charges the studio's saved card once for set-up, decided by Takbull's own answer. */
async function chargeSetup(
  service: SupabaseClient,
  api: TakbullApi,
  input: { tenantId: string; token: string; orderReference: string; amountAgorot: number; helpParts?: HelpPart[] },
): Promise<ChargeOutcome> {
  const { payer, language } = await loadStudioPayer(service, input.tenantId);
  const settings = await api.getDocumentSettings().catch(() => ({ DefaultDocumentType: undefined }));
  const documentType = Number(settings.DefaultDocumentType) > 0 ? Number(settings.DefaultDocumentType) : undefined;
  const total = minorToMajor(input.amountAgorot);
  const line = copy(language, "platform_setup_offer.charge_line");
  const request: TakbullChargeTokenRequest = {
    order_reference: input.orderReference,
    OrderTotalSum: total,
    Language: language,
    Currency: "ILS",
    CustomerFullName: payer.name,
    Customer: {
      CustomerFullName: payer.name,
      ...(payer.email ? { Email: payer.email } : {}),
      ...(payer.businessNumber ? { IdentityNumber: payer.businessNumber } : {}),
    },
    DealType: 1,
    CreateDocument: true,
    ...(documentType ? { DocumentType: documentType } : {}),
    Products: input.helpParts?.length
      ? input.helpParts.map((part) => {
        const partLine = helpPartLine(part, language);
        return { ProductName: partLine, Description: partLine, Price: minorToMajor(input.amountAgorot / input.helpParts!.length), Quantity: 1 };
      })
      : [{ ProductName: line, Description: line, Price: total, Quantity: 1 }],
    CreditCard: { CardExternalToken: input.token },
  };
  try {
    const answer = await api.chargeToken(request);
    const orderStatus = Number(answer.orderStatus);
    if (takbullTokenOutcome(answer) === "paid") {
      return {
        result: "paid",
        orderRef: answer.orderId != null ? String(answer.orderId) : null,
        documentId: answer.documentId != null ? String(answer.documentId) : null,
      };
    }
    if (FAILED_ORDER_STATUSES.has(orderStatus)) return { result: "declined", message: (answer.internalDescription ?? "declined").slice(0, 300) };
    // Anything else may still go through: never charged again; OpalSwift checks it.
    return { result: "unclear", message: `order status ${answer.orderStatus ?? "none"}, code ${answer.internalCode}` };
  } catch (err) {
    const message = (err instanceof Error ? err.message : "Takbull error").slice(0, 300);
    const details = (err as { details?: { code?: unknown; httpStatus?: number } }).details;
    if (details?.code != null || (details?.httpStatus && details.httpStatus < 500 && details.httpStatus !== 429)) {
      return { result: "declined", message }; // Takbull refused it: nothing was charged.
    }
    return { result: "unclear", message: `no answer: ${message}` };
  }
}

/**
 * What the studio has paid for help so far (real payments that went through), from the one
 * database function the ₪390 limit reads: studio_help_paid_agorot. Unknown counts as nothing
 * paid only when the database has no answer at all.
 */
export async function helpPaidSoFar(service: SupabaseClient, tenantId: string): Promise<number> {
  const { data, error } = await service.rpc("studio_help_paid_agorot", { p_tenant_id: tenantId });
  if (error) throw new Error(`help paid so far: ${error.message}`);
  return Math.max(0, Number(data) || 0);
}

export type BuySetupResult =
  | { ok: true; status: "paid" }
  | { ok: false; code: "no_plan" | "already_included" | "offer_open" | "no_card" | "declined" | "unclear" | "not_set_up"; message?: string };

/** What settles a set-up, help or offer charge: Takbull's order number and its document. */
interface SettleProof {
  orderRef: string | null;
  documentId: string | null;
  /** Takbull's transaction, known only from the notice. */
  transactionId?: string | null;
}

/**
 * Set-up bought later went through: settled once (only a pending row moves), whether the answer
 * to Pay said so or Takbull's later notice did. False when it was already settled.
 */
async function settleSetupPurchase(
  service: SupabaseClient,
  row: { id: string; tenant_id: string; amount_agorot: number },
  proof: SettleProof,
  deps: SetupOfferDeps,
): Promise<boolean> {
  const stamp = new Date().toISOString();
  const { data: settled } = await service.from("platform_setup_purchases")
    .update({ status: "succeeded", takbull_order_ref: proof.orderRef, error_message: null, updated_at: stamp })
    .eq("id", row.id).eq("status", "pending").select("id").maybeSingle();
  if (!settled) return false;
  await recordHqPayment(service, {
    studioTenantId: row.tenant_id,
    chargeType: "setup",
    amountAgorot: row.amount_agorot,
    description: "OpalSwift set-up",
    providerRef: proof.orderRef ? `takbull_order_${proof.orderRef}` : `${SETUP_PURCHASE_ORDER_PREFIX}${row.id}`,
    documentId: proof.documentId,
  });
  await service.from("studio_subscriptions").update({ setup_included: true, updated_at: stamp }).eq("tenant_id", row.tenant_id);
  await deps.notifyOwner?.({ type: "setup_bought_later", tenantId: row.tenant_id, amountAgorot: row.amount_agorot }).catch((e) => console.error("set-up: owner email failed", e));
  return true;
}

/** Help parts bought later went through: settled once, like settleSetupPurchase. */
async function settleHelpPurchase(
  service: SupabaseClient,
  row: { id: string; tenant_id: string; parts: HelpPart[] },
  proof: SettleProof,
  deps: SetupOfferDeps,
): Promise<boolean> {
  const stamp = new Date().toISOString();
  const { data: settled } = await service.from("platform_help_purchases")
    .update({ status: "succeeded", takbull_order_ref: proof.orderRef, error_message: null, updated_at: stamp })
    .eq("id", row.id).eq("status", "pending").select("id").maybeSingle();
  if (!settled) return false;
  await service.rpc("add_studio_help_parts", { p_tenant_id: row.tenant_id, p_parts: row.parts });
  await deps.notifyOwner?.({ type: "help_paid", tenantId: row.tenant_id, parts: row.parts, later: true }).catch((e) => console.error("help: owner email failed", e));
  return true;
}

/** The set-up offer's charge went through: settled once, like settleSetupPurchase. */
async function settleSetupOffer(
  service: SupabaseClient,
  row: { id: string; tenant_id: string; chosen_part: HelpPart | null },
  amountAgorot: number,
  proof: SettleProof,
  deps: SetupOfferDeps,
): Promise<boolean> {
  const stamp = new Date().toISOString();
  const { data: settled } = await service.from("platform_setup_offers").update({
    status: "paid",
    charge_status: "succeeded",
    charge_error: null,
    takbull_order_ref: proof.orderRef,
    paid_at: stamp,
    answered_at: stamp,
    updated_at: stamp,
  }).eq("id", row.id).eq("charge_status", "pending").select("id").maybeSingle();
  if (!settled) return false;
  await recordHqPayment(service, {
    studioTenantId: row.tenant_id,
    chargeType: "setup",
    amountAgorot,
    description: "OpalSwift set-up (first studios' offer)",
    providerRef: proof.orderRef ? `takbull_order_${proof.orderRef}` : `${SETUP_OFFER_ORDER_PREFIX}${row.id}`,
    documentId: proof.documentId,
  });
  if (row.chosen_part) await service.rpc("add_studio_help_parts", { p_tenant_id: row.tenant_id, p_parts: [row.chosen_part] });
  else await service.from("studio_subscriptions").update({ setup_included: true, updated_at: stamp }).eq("tenant_id", row.tenant_id);
  const choice: SetupOfferChoice = row.chosen_part ?? "full";
  await deps.notifyOwner?.({ type: "paid", tenantId: row.tenant_id, amountAgorot, choice }).catch((e) => console.error("setup offer: owner email failed", e));
  return true;
}

/**
 * Set-up bought later, from Your OpalSwift plan: only for a studio whose plan payment went
 * through, once, at the full set-up fee (₪1 while prices are not live). A studio with an open
 * offer sees the offer instead.
 */
export async function buySetupLater(service: SupabaseClient, tenantId: string, deps: SetupOfferDeps = {}): Promise<BuySetupResult> {
  const { data: sub } = await service.from("studio_subscriptions").select("card_last4, setup_included").eq("tenant_id", tenantId).maybeSingle();
  if (!sub?.card_last4) return { ok: false, code: "no_plan" };
  if (sub.setup_included) return { ok: false, code: "already_included" };
  const { data: paid } = await service.from("platform_payments").select("id").eq("tenant_id", tenantId).eq("status", "succeeded").limit(1);
  if (!(paid ?? []).length) return { ok: false, code: "no_plan" };
  const offer = await loadOwnOffer(service, tenantId);
  if (offer && stillOpen(offer, (deps.now ?? (() => new Date()))())) return { ok: false, code: "offer_open" };
  const { data: token } = await service.rpc("get_studio_card_token", { p_tenant_id: tenantId });
  if (typeof token !== "string" || !token) return { ok: false, code: "no_card" };
  let api: TakbullApi;
  try {
    api = deps.api ?? (await takbullApiForPlatform(service));
  } catch {
    return { ok: false, code: "not_set_up" };
  }
  const amount = setupChargeAgorot({ live: PLATFORM_PRICES_LIVE, paidForHelpAgorot: await helpPaidSoFar(service, tenantId) });
  // The unique index allows one waiting or paid row: a second press can't charge twice.
  const { data: row, error } = await service.from("platform_setup_purchases")
    .insert({ tenant_id: tenantId, amount_agorot: amount, live_price: isLivePrice(amount), status: "pending" })
    .select("id").maybeSingle();
  if (error || !row?.id) return { ok: false, code: "unclear" };
  const outcome = await chargeSetup(service, api, { tenantId, token, orderReference: `${SETUP_PURCHASE_ORDER_PREFIX}${row.id}`, amountAgorot: amount });
  const stamp = new Date().toISOString();
  if (outcome.result === "paid") {
    await settleSetupPurchase(service, { id: row.id, tenant_id: tenantId, amount_agorot: amount }, outcome, deps);
    return { ok: true, status: "paid" };
  }
  if (outcome.result === "declined") {
    await service.from("platform_setup_purchases").update({ status: "failed", error_message: outcome.message, updated_at: stamp }).eq("id", row.id);
    return { ok: false, code: "declined", message: outcome.message };
  }
  await service.from("platform_setup_purchases").update({ error_message: outcome.message, updated_at: stamp }).eq("id", row.id);
  await deps.notifyOwner?.({ type: "charge_unclear", tenantId, message: outcome.message }).catch((e) => console.error("set-up: owner email failed", e));
  return { ok: false, code: "unclear" };
}

export type BuyHelpResult =
  | { ok: true; status: "paid" }
  | { ok: false; code: "no_plan" | "no_parts" | "already_included" | "no_card" | "declined" | "unclear" | "not_set_up"; message?: string };

/**
 * Help parts bought later, from Your OpalSwift plan (owner: every option at sign-up is also
 * available later): only for a studio whose plan payment went through and that has no full
 * set-up, each part once, at the part price (₪1 a part while prices are not live).
 */
export async function buyHelpPartsLater(
  service: SupabaseClient,
  tenantId: string,
  requested: unknown,
  deps: SetupOfferDeps = {},
): Promise<BuyHelpResult> {
  const { data: sub } = await service.from("studio_subscriptions").select("card_last4, setup_included, help_parts").eq("tenant_id", tenantId).maybeSingle();
  if (!sub?.card_last4) return { ok: false, code: "no_plan" };
  if (sub.setup_included) return { ok: false, code: "already_included" };
  const owned = parseHelpParts(sub.help_parts ?? []);
  const parts = parseHelpParts(requested).filter((p) => !owned.includes(p));
  if (!parts.length) return { ok: false, code: "no_parts" };
  const { data: paid } = await service.from("platform_payments").select("id").eq("tenant_id", tenantId).eq("status", "succeeded").limit(1);
  if (!(paid ?? []).length) return { ok: false, code: "no_plan" };
  const { data: token } = await service.rpc("get_studio_card_token", { p_tenant_id: tenantId });
  if (typeof token !== "string" || !token) return { ok: false, code: "no_card" };
  let api: TakbullApi;
  try {
    api = deps.api ?? (await takbullApiForPlatform(service));
  } catch {
    return { ok: false, code: "not_set_up" };
  }
  const amount = helpPartsChargeAgorot(parts, { live: PLATFORM_PRICES_LIVE, paidForHelpAgorot: await helpPaidSoFar(service, tenantId) });
  if (amount <= 0) {
    // Already paid the full set-up price in parts: nothing more to charge (never happens with
    // ₪149 parts, kept so the limit can never charge ₪0 on a card).
    await service.rpc("add_studio_help_parts", { p_tenant_id: tenantId, p_parts: parts });
    return { ok: true, status: "paid" };
  }
  // The unique index allows one waiting row: a second press can't charge twice.
  const { data: row, error } = await service.from("platform_help_purchases")
    .insert({ tenant_id: tenantId, parts, amount_agorot: amount, live_price: isLivePrice(amount), status: "pending" })
    .select("id").maybeSingle();
  if (error || !row?.id) return { ok: false, code: "unclear" };
  const outcome = await chargeSetup(service, api, {
    tenantId,
    token,
    orderReference: `${HELP_PURCHASE_ORDER_PREFIX}${row.id}`,
    amountAgorot: amount,
    helpParts: parts,
  });
  const stamp = new Date().toISOString();
  if (outcome.result === "paid") {
    await settleHelpPurchase(service, { id: row.id, tenant_id: tenantId, parts }, outcome, deps);
    return { ok: true, status: "paid" };
  }
  if (outcome.result === "declined") {
    await service.from("platform_help_purchases").update({ status: "failed", error_message: outcome.message, updated_at: stamp }).eq("id", row.id);
    return { ok: false, code: "declined", message: outcome.message };
  }
  await service.from("platform_help_purchases").update({ error_message: outcome.message, updated_at: stamp }).eq("id", row.id);
  await deps.notifyOwner?.({ type: "charge_unclear", tenantId, message: outcome.message }).catch((e) => console.error("help: owner email failed", e));
  return { ok: false, code: "unclear" };
}

export type PayResult =
  | { ok: true; status: "paid" }
  | { ok: false; code: "no_offer" | "closed" | "no_card" | "declined" | "unclear" | "not_set_up" | "bad_choice"; message?: string };

/**
 * Pay: charges the offer price on the studio's saved card, once, for what the studio picked:
 * the full set-up, or help with one part it doesn't have yet.
 */
export async function paySetupOffer(
  service: SupabaseClient,
  tenantId: string,
  choice: SetupOfferChoice | null,
  deps: SetupOfferDeps = {},
): Promise<PayResult> {
  const now = (deps.now ?? (() => new Date()))();
  const row = await loadOwnOffer(service, tenantId);
  if (!row) return { ok: false, code: "no_offer" };
  if (row.status === "paid") return { ok: true, status: "paid" };
  if (!stillOpen(row, now)) return { ok: false, code: "closed" };
  if (row.charge_status === "pending") return { ok: false, code: "unclear" };
  if (!choice) return { ok: false, code: "bad_choice" };
  // Never charge for something the studio already has (full set-up covers every part).
  const { data: sub } = await service.from("studio_subscriptions").select("setup_included, help_parts").eq("tenant_id", tenantId).maybeSingle();
  if (sub?.setup_included || (choice !== "full" && parseHelpParts(sub?.help_parts ?? []).includes(choice))) {
    return { ok: false, code: "bad_choice" };
  }
  const part: HelpPart | null = choice === "full" ? null : choice;
  const { data: token } = await service.rpc("get_studio_card_token", { p_tenant_id: tenantId });
  if (typeof token !== "string" || !token) return { ok: false, code: "no_card" };
  let api: TakbullApi;
  try {
    api = deps.api ?? (await takbullApiForPlatform(service));
  } catch {
    return { ok: false, code: "not_set_up" };
  }
  const amount = setupOfferChargeAgorot({ live: PLATFORM_PRICES_LIVE });
  // Claim the charge first, so two presses can never charge twice.
  const { data: claimed } = await service.from("platform_setup_offers")
    .update({ charge_status: "pending", charge_amount_agorot: amount, charge_error: null, chosen_part: part, updated_at: now.toISOString() })
    .eq("id", row.id).in("charge_status", ["none", "failed"]).in("status", ["open", "accepted"]).select("id").maybeSingle();
  if (!claimed) return { ok: false, code: "unclear" };

  const outcome = await chargeSetup(service, api, {
    tenantId,
    token,
    orderReference: `${SETUP_OFFER_ORDER_PREFIX}${row.id}`,
    amountAgorot: amount,
    ...(part ? { helpParts: [part] } : {}),
  });
  const stamp = new Date().toISOString();
  if (outcome.result === "paid") {
    await settleSetupOffer(service, { id: row.id, tenant_id: tenantId, chosen_part: part }, amount, outcome, deps);
    return { ok: true, status: "paid" };
  }
  if (outcome.result === "declined") {
    await service.from("platform_setup_offers").update({ charge_status: "failed", charge_error: outcome.message, updated_at: stamp }).eq("id", row.id);
    return { ok: false, code: "declined", message: outcome.message };
  }
  await service.from("platform_setup_offers").update({ charge_error: outcome.message, updated_at: stamp }).eq("id", row.id);
  await deps.notifyOwner?.({ type: "charge_unclear", tenantId, message: outcome.message }).catch((e) => console.error("setup offer: owner email failed", e));
  return { ok: false, code: "unclear" };
}

export type SetupChargeIpnResult =
  | { status: "succeeded" | "failed"; id: string; duplicate: boolean }
  | { status: "pending" | "amount_mismatch"; id: string }
  | { status: "unverified"; id: string; reason: string }
  | { status: "unknown_order" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** True when Takbull's notice names a set-up, help or offer charge (sp_, hp_ or so_). */
export function isSetupChargeNotice(ipn: Pick<TakbullIpn, "orderReference">): boolean {
  const ref = ipn.orderReference ?? "";
  return [SETUP_PURCHASE_ORDER_PREFIX, HELP_PURCHASE_ORDER_PREFIX, SETUP_OFFER_ORDER_PREFIX].some((p) => ref.startsWith(p));
}

/**
 * Takbull's notice for a set-up, help or offer charge on the saved card (repeat-charge-notice-
 * refused, same kind): when the answer to Pay was unclear the row stays pending, and only this
 * notice settles it. ChargeToken answers with Takbull's order number, while the notice names the
 * order by its uniqId, so the order is confirmed with Takbull's own GetOrder (its order_reference
 * is our "sp_/hp_/so_<id>"), then ValidateNotification and GetTransaction decide, for our amount.
 * Settles once: a row that is no longer pending never moves.
 */
export async function processSetupChargeIpn(
  service: SupabaseClient,
  ipn: TakbullIpn,
  deps: SetupOfferDeps = {},
): Promise<SetupChargeIpnResult> {
  const ref = ipn.orderReference ?? "";
  const prefix = [SETUP_PURCHASE_ORDER_PREFIX, HELP_PURCHASE_ORDER_PREFIX, SETUP_OFFER_ORDER_PREFIX].find((p) => ref.startsWith(p));
  const id = prefix ? ref.slice(prefix.length) : "";
  if (!prefix || !UUID.test(id)) return { status: "unknown_order" };

  type Found = { tenantId: string; amount: number; pending: boolean; settle: (proof: SettleProof) => Promise<boolean>; fail: (message: string) => Promise<boolean> };
  const stampNow = () => new Date().toISOString();
  let found: Found | null = null;
  if (prefix === SETUP_OFFER_ORDER_PREFIX) {
    const { data } = await service.from("platform_setup_offers").select("id, tenant_id, charge_status, charge_amount_agorot, chosen_part").eq("id", id).maybeSingle();
    const row = data as { id: string; tenant_id: string; charge_status: string; charge_amount_agorot: number | null; chosen_part: HelpPart | null } | null;
    if (row) {
      const amount = Number(row.charge_amount_agorot) || 0;
      found = {
        tenantId: row.tenant_id,
        amount,
        pending: row.charge_status === "pending",
        settle: (proof) => settleSetupOffer(service, row, amount, proof, deps),
        fail: async (message) => {
          const { data: moved } = await service.from("platform_setup_offers").update({ charge_status: "failed", charge_error: message, updated_at: stampNow() })
            .eq("id", row.id).eq("charge_status", "pending").select("id").maybeSingle();
          return !!moved;
        },
      };
    }
  } else {
    const table = prefix === SETUP_PURCHASE_ORDER_PREFIX ? "platform_setup_purchases" : "platform_help_purchases";
    const cols = prefix === SETUP_PURCHASE_ORDER_PREFIX ? "id, tenant_id, status, amount_agorot" : "id, tenant_id, status, amount_agorot, parts";
    const { data } = await service.from(table).select(cols).eq("id", id).maybeSingle();
    const row = data as { id: string; tenant_id: string; status: string; amount_agorot: number; parts?: unknown } | null;
    if (row) {
      found = {
        tenantId: row.tenant_id,
        amount: Number(row.amount_agorot) || 0,
        pending: row.status === "pending",
        settle: (proof) => prefix === SETUP_PURCHASE_ORDER_PREFIX
          ? settleSetupPurchase(service, row, proof, deps)
          : settleHelpPurchase(service, { id: row.id, tenant_id: row.tenant_id, parts: parseHelpParts(row.parts ?? []) }, proof, deps),
        fail: async (message) => {
          const { data: moved } = await service.from(table).update({ status: "failed", error_message: message, updated_at: stampNow() })
            .eq("id", row.id).eq("status", "pending").select("id").maybeSingle();
          return !!moved;
        },
      };
    }
  }
  if (!found) return { status: "unknown_order" };
  // Settled already (paid, declined, or never charged): a repeated notice changes nothing.
  if (!found.pending) return { status: "succeeded", id, duplicate: true };

  const uniqId = ipn.uniqId;
  if (!uniqId) return { status: "unverified", id, reason: "no order" };
  const api = deps.api ?? (await takbullApiForPlatform(service));
  const order = await api.getOrder(uniqId);
  if (!takbullOrderIsOurs(order, uniqId, ref)) return { status: "unverified", id, reason: "order is not this charge" };
  const validation = await api.validateNotification(uniqId);
  const transaction = ipn.transactionInternalNumber ? await api.getTransaction(ipn.transactionInternalNumber) : null;
  const outcome = takbullOutcome({ expectedMinor: found.amount, expectedCurrency: "ILS", validation, transaction });

  if (outcome === "unverified") return { status: "unverified", id, reason: validation.internalDescription ?? "not confirmed" };
  if (outcome === "pending") return { status: "pending", id };
  if (outcome === "amount_mismatch") {
    console.error("set-up charge: Takbull's amount differs from ours", ref, ipn.transactionInternalNumber);
    return { status: "amount_mismatch", id };
  }
  if (outcome === "failed") {
    const moved = await found.fail((ipn.statusDescription ?? "declined").slice(0, 300));
    return { status: "failed", id, duplicate: !moved };
  }
  const settled = await found.settle({
    orderRef: order.uniqId ?? uniqId,
    documentId: transaction?.invoiceUniqId ?? null,
    transactionId: ipn.transactionInternalNumber ?? null,
  });
  return { status: "succeeded", id, duplicate: !settled };
}
