import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";
import type { TakbullApi, TakbullChargeTokenRequest } from "./client.ts";
import { takbullApiForPlatform } from "./index.ts";
import { helpPartLine, loadStudioPayer } from "./platform-billing.ts";
import { FAILED_ORDER_STATUSES } from "./platform-billing-charge.ts";
import { recordHqPayment, recordHqRefund } from "./platform-hq-ledger.ts";
import { minorToMajor } from "../../email-dist/money.js";
import { formatCurrency, formatDate, localeFor } from "../../email-dist/format.js";
import type { Language } from "../../email-dist/i18n/languages.js";
import {
  PLATFORM_HELP_PART_AGOROT,
  PLATFORM_PRICES_LIVE,
  SETUP_FEE_AGOROT,
  SETUP_OFFER_DAYS,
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

/**
 * The set-up offer (owner, 23 Dec 2026). After a studio's first real plan payment, the first
 * SETUP_OFFER_PLACES paying studios get an email offering set-up for SETUP_OFFER_PRICE_AGOROT,
 * open for SETUP_OFFER_DAYS (assign_setup_offers picks them, race-safe). Accept opens a page
 * with the price and what's included; it charges the saved card only when Pay is pressed.
 * No thanks is one press, with an optional "Did you manage on your own?". A declined or expired
 * place passes to the next paying studio. The price buys the full set-up or help with one part,
 * whichever the studio picks on the page. A studio that already paid the full set-up, or for help
 * with a part, gets the difference refunded instead (retried daily, OpalSwift alerted when it fails).
 * OpalSwift (SUPPORT_EMAIL) is emailed on accept, decline, payment and refund.
 * Never mentioned on the website, the terms or the payment page.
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
  api?: TakbullApi;
  now?: () => Date;
  /** Emails the studio's admins the offer (or the refund notice) for this row. */
  sendOffer?: (row: SetupOfferRow) => Promise<void>;
  /** Emails OpalSwift. */
  notifyOwner?: (event: OwnerEvent) => Promise<void>;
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
}): { subject: string; html: string } {
  const he = input.language === "he";
  const money = (a: number) => formatCurrency(a, "ILS", input.language);
  const price = money(SETUP_OFFER_PRICE_AGOROT), full = money(SETUP_FEE_AGOROT), part = money(PLATFORM_HELP_PART_AGOROT);
  const name = input.studioName;
  let subject: string;
  let lines: string[];
  let items: string[] = [];
  let after: string[] = [];
  let buttons: Array<{ label: string; href: string; primary: boolean }> = [];
  if (input.kind === "refund") {
    const back = money(input.refundAgorot ?? 0);
    const forPart = input.chosenPart != null;
    subject = he
      ? (forPart ? `אנחנו מחזירים לכם ${back} מהתשלום על העזרה` : `אנחנו מחזירים לכם ${back} מדמי ההקמה`)
      : (forPart ? `We're refunding ${back} of what you paid for help` : `We're refunding ${back} of your set-up fee`);
    lines = he
      ? [
        forPart
          ? `שלום, תודה שבחרתם ב-OpalSwift עבור ${name}. אתם מהעסקים הראשונים שמשלמים, ולכן העזרה בחלק אחד עולה לכם ${price} במקום ${part}.`
          : `שלום, תודה שבחרתם ב-OpalSwift עבור ${name}. אתם מהעסקים הראשונים שמשלמים, ולכן ההקמה עולה לכם ${price} במקום ${full}.`,
        `אנחנו מחזירים את ההפרש, ${back}, לכרטיס ששילמתם בו. לא צריך לעשות כלום. נשלח לכם מייל כדי לקבוע את הפגישה.`,
      ]
      : [
        forPart
          ? `Hello, thank you for choosing OpalSwift for ${name}. You're one of our first paying studios, so your help with one part costs ${price} instead of ${part}.`
          : `Hello, thank you for choosing OpalSwift for ${name}. You're one of our first paying studios, so your set-up costs ${price} instead of ${full}.`,
        `We're refunding the difference, ${back}, to the card you paid with. You don't need to do anything. We'll email you to arrange your session.`,
      ];
  } else {
    const until = input.expiresAt ? formatDate(input.expiresAt, localeFor(input.language), { timeZone: STUDIO_TIME_ZONE }) : "";
    subject = he ? `הקמה ב-${price}, כאחד העסקים הראשונים שלנו` : `Set-up for ${price}, as one of our first studios`;
    lines = he
      ? [`שלום, תודה שבחרתם ב-OpalSwift עבור ${name}. אתם מהעסקים הראשונים שמשלמים, ולכן נשמח להציע לכם אחת מהאפשרויות האלה ב-${price}:`]
      : [`Hello, thank you for choosing OpalSwift for ${name}. You're one of our first paying studios, so we'd like to offer you either of these for ${price}:`];
    items = he
      ? [
        `הקמה מלאה (בדרך כלל ${full}): פגישה חיה של שעה שבה נייבא יחד את רשימת הלקוחות ונראה איך מגישים בקשה לסליקת אשראי, ועוד 30 ימי תמיכה במייל (תשובה תוך 2 ימי עבודה).`,
        `עזרה בחלק אחד (בדרך כלל ${part}): פגישת וידאו של 30 דקות על חלק אחד לבחירתכם: תשלומים בכרטיס אשראי, העברת הנתונים, או מה שאתם מציעים והמחירים.`,
      ]
      : [
        `Full set-up (usually ${full}): a 1-hour live session where we import your client list together and show you how to apply for card payments, plus 30 days of email support (answers within 2 working days).`,
        `Help with one part (usually ${part}): a 30-minute video session on one part you pick: card payments, moving your data in, or what you offer and prices.`,
      ];
    after = he
      ? [`בוחרים בעמוד הבא. ההצעה בתוקף עד ${until}. משלמים רק אם מקבלים אותה, בכרטיס שכבר משמש למנוי.`]
      : [`You choose on the next page. The offer is open until ${until}. You pay only if you accept, with the card you already use for your plan.`];
    const base = input.pageUrl;
    buttons = [
      { label: he ? `לבחור ב-${price}` : `Choose for ${price}`, href: `${base}?answer=accept`, primary: true },
      { label: he ? "לא תודה" : "No thanks", href: `${base}?answer=decline`, primary: false },
    ];
  }
  const button = (b: { label: string; href: string; primary: boolean }) =>
    `<a href="${esc(b.href)}" style="display:inline-block;margin:0 8px 8px 0;padding:10px 16px;border-radius:6px;text-decoration:none;`
    + (b.primary ? "background:#111827;color:#ffffff" : "background:#ffffff;color:#111827;border:1px solid #111827")
    + `">${esc(b.label)}</a>`;
  const html = `<!doctype html><html dir="${he ? "rtl" : "ltr"}"><body style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5;color:#1f2937">`
    + lines.map((l) => `<p>${esc(l)}</p>`).join("")
    + (items.length ? `<ul>${items.map((i) => `<li style="margin-bottom:6px">${esc(i)}</li>`).join("")}</ul>` : "")
    + after.map((l) => `<p>${esc(l)}</p>`).join("")
    + (buttons.length ? `<p>${buttons.map(button).join("")}</p>` : "")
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
        ? { subject: `Set-up paid: arrange the session with ${studioName}`, text: `${who} paid ${money(event.amountAgorot)} for the full set-up (the offer), and its plan payment went through. Email them to arrange the session.` }
        : { subject: `Help paid: arrange a 30-minute session with ${studioName}`, text: `${who} paid ${money(event.amountAgorot)} for help with ${HELP_PART_NAMES[event.choice]} (the offer), and its plan payment went through. Email them to arrange it.` };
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
  const { data, error } = await service.rpc("assign_setup_offers", {
    p_places: SETUP_OFFER_PLACES,
    p_days: SETUP_OFFER_DAYS,
    p_price_agorot: SETUP_OFFER_PRICE_AGOROT,
    p_setup_fee: SETUP_FEE_AGOROT,
    p_part_price: PLATFORM_HELP_PART_AGOROT,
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
  const line = language === "he" ? "פגישת הקמה ו-30 ימי תמיכה במייל" : "Set-up session and 30 days of email support";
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
    if (Number(answer.internalCode) === 0 && orderStatus === 3) {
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
    await recordHqPayment(service, {
      studioTenantId: tenantId,
      chargeType: "setup",
      amountAgorot: amount,
      description: "OpalSwift set-up",
      providerRef: outcome.orderRef ? `takbull_order_${outcome.orderRef}` : `${SETUP_PURCHASE_ORDER_PREFIX}${row.id}`,
      documentId: outcome.documentId,
    });
    await service.from("platform_setup_purchases").update({ status: "succeeded", takbull_order_ref: outcome.orderRef, updated_at: stamp }).eq("id", row.id);
    await service.from("studio_subscriptions").update({ setup_included: true, updated_at: stamp }).eq("tenant_id", tenantId);
    await deps.notifyOwner?.({ type: "setup_bought_later", tenantId, amountAgorot: amount }).catch((e) => console.error("set-up: owner email failed", e));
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
    await service.from("platform_help_purchases").update({ status: "succeeded", takbull_order_ref: outcome.orderRef, updated_at: stamp }).eq("id", row.id);
    await service.rpc("add_studio_help_parts", { p_tenant_id: tenantId, p_parts: parts });
    await deps.notifyOwner?.({ type: "help_paid", tenantId, parts, later: true }).catch((e) => console.error("help: owner email failed", e));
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
    await recordHqPayment(service, {
      studioTenantId: tenantId,
      chargeType: "setup",
      amountAgorot: amount,
      description: "OpalSwift set-up (first studios' offer)",
      providerRef: outcome.orderRef ? `takbull_order_${outcome.orderRef}` : `${SETUP_OFFER_ORDER_PREFIX}${row.id}`,
      documentId: outcome.documentId,
    });
    await service.from("platform_setup_offers").update({
      status: "paid",
      charge_status: "succeeded",
      takbull_order_ref: outcome.orderRef,
      paid_at: stamp,
      answered_at: stamp,
      updated_at: stamp,
    }).eq("id", row.id);
    if (part) await service.rpc("add_studio_help_parts", { p_tenant_id: tenantId, p_parts: [part] });
    else await service.from("studio_subscriptions").update({ setup_included: true, updated_at: stamp }).eq("tenant_id", tenantId);
    await deps.notifyOwner?.({ type: "paid", tenantId, amountAgorot: amount, choice }).catch((e) => console.error("setup offer: owner email failed", e));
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
