/**
 * Studio shop emails (plain announcement layout, no React):
 *  - to the studio when a family's order is paid: the items to get ready;
 *  - to the family when the studio marks the order ready to collect;
 *  - public Shop page: to the buyer when they order, and to the studio when the buyer
 *    will pay the studio directly.
 * Each send is logged under a dunning_key, so a retry never sends twice.
 * A failed email never undoes the order or the payment.
 */
import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";
import { formatCurrency } from "../email-dist/format.js";
import { announcementAlreadySent, sendLoggedAnnouncementOnce } from "../logged-announcement.ts";
import { resolveEnrolmentNotificationRecipient } from "../enrolment-recipient.ts";
import { TENANT_SENDER_COLUMNS } from "../notification-from.ts";
import { tenantBaseUrl } from "../tenant-url.ts";
import { buildBuyerShopOrderPlacedEmail, buildFamilyShopOrderReadyEmail, buildStudioShopOrderPaidEmail, buildStudioShopOrderSentInEmail, type ShopEmailLine } from "./email-copy.ts";
import { resolveEmailLanguage } from "../resolve-email-language.ts";
import { CLIENT_PORTAL_PATH } from "../email-dist/appPaths.js";
import { languageOf, type Language } from "../email-dist/i18n/languages.js";

interface Loaded {
  order: {
    id: string;
    tenant_id: string;
    person_id: string;
    ordered_by: string | null;
    status: string;
    total_minor: number;
    currency: string;
    ready_at: string | null;
    pay_by_cash: boolean;
    contact_name: string | null;
    contact_email: string | null;
    contact_phone: string | null;
  };
  lines: ShopEmailLine[];
  tenant: Record<string, unknown>;
  forName: string;
}

async function load(service: SupabaseClient, orderId: string): Promise<Loaded | null> {
  const { data: order } = await service
    .from("shop_orders")
    .select("id, tenant_id, person_id, ordered_by, status, total_minor, currency, ready_at, pay_by_cash, contact_name, contact_email, contact_phone")
    .eq("id", orderId)
    .maybeSingle();
  if (!order) return null;
  const [{ data: lines }, { data: tenant }, { data: person }, { data: requests }] = await Promise.all([
    service
      .from("shop_order_lines")
      .select("product_name, variant_label, quantity")
      .eq("order_id", orderId)
      .order("position"),
    service
      .from("tenants")
      .select(`id, name, language_default, primary_color, accent_color, ${TENANT_SENDER_COLUMNS}`)
      .eq("id", order.tenant_id)
      .maybeSingle(),
    service.from("people").select("name").eq("id", order.person_id).maybeSingle(),
    // A client discount or coupon comes off the order's payment request: the emails show what is paid.
    service.from("job_payment_requests").select("discount_minor, status").eq("shop_order_id", orderId),
  ]);
  const discountMinor = (requests ?? [])
    .filter((r) => r.status !== "cancelled")
    .reduce((sum, r) => sum + (Number(r.discount_minor) || 0), 0);
  if (!tenant) return null;
  return {
    order: { ...(order as Loaded["order"]), total_minor: Math.max(0, (order.total_minor as number) - discountMinor) },
    lines: (lines ?? []).map((l) => ({
      name: l.product_name as string,
      size: l.variant_label as string,
      quantity: l.quantity as number,
    })),
    tenant: tenant as Record<string, unknown>,
    forName: (person?.name as string | undefined) ?? "—",
  };
}

const lang = (t: Record<string, unknown>): Language => languageOf(t.language_default, "he");
const baseUrl = (t: Record<string, unknown>) =>
  tenantBaseUrl(t as { subdomain: string; custom_domain?: string | null });

/** Tell the studio about a paid order. Safe to call more than once. */
export async function notifyStudioShopOrderPaid(service: SupabaseClient, orderId: string): Promise<boolean> {
  const l = await load(service, orderId);
  if (!l || !["paid", "ready", "collected"].includes(l.order.status)) return false;
  const key = `shop_order:${orderId}:paid`;
  if (await announcementAlreadySent(service, l.order.tenant_id, key)) return false;
  const to = String(l.tenant.contact_email ?? "").trim();
  if (!to) return false;
  const language = lang(l.tenant);
  const email = buildStudioShopOrderPaidEmail({
    language,
    forName: l.forName,
    totalFormatted: formatCurrency(l.order.total_minor, l.order.currency, language),
    lines: l.lines,
    shopUrl: `${baseUrl(l.tenant)}/admin/shop`,
  });
  return (await sendLoggedAnnouncementOnce(service, {
    tenant: l.tenant,
    tenantId: l.order.tenant_id,
    to,
    personId: null,
    key,
    templateName: "shop_order_paid",
    variables: { shop_order_id: orderId },
    ...email,
  })) === "sent";
}

/** Tell the family their order is ready to collect: the person who ordered, else the child's guardian. */
export async function notifyFamilyShopOrderReady(service: SupabaseClient, orderId: string): Promise<boolean> {
  const l = await load(service, orderId);
  if (!l || l.order.status !== "ready") return false;
  const key = `shop_order:${orderId}:ready`;
  if (await announcementAlreadySent(service, l.order.tenant_id, key)) return false;
  const recipient =
    (l.order.ordered_by
      ? await resolveEnrolmentNotificationRecipient(service, l.order.tenant_id, l.order.ordered_by)
      : null) ?? (await resolveEnrolmentNotificationRecipient(service, l.order.tenant_id, l.order.person_id));
  if (!recipient) return false;
  // Client emails go in the client's own language.
  const language = await resolveEmailLanguage(service, {
    tenantId: l.order.tenant_id,
    personId: recipient.personId,
    tenantDefault: l.tenant.language_default as string | null,
  });
  const email = buildFamilyShopOrderReadyEmail({
    language,
    studioName: l.tenant.name as string,
    forName: l.forName,
    lines: l.lines,
    portalUrl: `${baseUrl(l.tenant)}${CLIENT_PORTAL_PATH}`,
  });
  return (await sendLoggedAnnouncementOnce(service, {
    tenant: l.tenant,
    tenantId: l.order.tenant_id,
    to: recipient.email,
    personId: recipient.personId,
    language,
    key,
    templateName: "shop_order_ready",
    variables: { shop_order_id: orderId },
    ...email,
  })) === "sent";
}

/** Called once a job payment request is paid: emails the studio if it was a shop order. Never throws. */
export async function notifyIfShopOrderPaid(service: SupabaseClient, requestId: string): Promise<void> {
  try {
    const { data } = await service
      .from("job_payment_requests")
      .select("shop_order_id")
      .eq("id", requestId)
      .maybeSingle();
    if (data?.shop_order_id) await notifyStudioShopOrderPaid(service, data.shop_order_id as string);
  } catch (err) {
    console.error("[studio-shop] order email failed", err);
  }
}

const money = (l: Loaded, language: Language = lang(l.tenant)) =>
  formatCurrency(l.order.total_minor, l.order.currency, language);

/** Public Shop page: thank the buyer, with the pay link for card orders. Safe to call more than once. */
export async function notifyBuyerShopOrderPlaced(
  service: SupabaseClient,
  orderId: string,
  payToken: string | null,
): Promise<boolean> {
  const l = await load(service, orderId);
  if (!l || l.order.status !== "awaiting_payment" || !l.order.contact_email) return false;
  const key = `shop_order:${orderId}:placed`;
  if (await announcementAlreadySent(service, l.order.tenant_id, key)) return false;
  const language = await resolveEmailLanguage(service, {
    tenantId: l.order.tenant_id,
    personId: l.order.person_id,
    email: l.order.contact_email,
    tenantDefault: l.tenant.language_default as string | null,
  });
  const email = buildBuyerShopOrderPlacedEmail({
    language,
    studioName: l.tenant.name as string,
    buyerName: l.order.contact_name ?? l.forName,
    totalFormatted: money(l, language),
    lines: l.lines,
    payByCash: l.order.pay_by_cash,
    payUrl: !l.order.pay_by_cash && payToken ? `${baseUrl(l.tenant)}/pay/${payToken}` : null,
  });
  return (await sendLoggedAnnouncementOnce(service, {
    tenant: l.tenant,
    tenantId: l.order.tenant_id,
    to: l.order.contact_email,
    personId: l.order.person_id,
    language,
    key,
    templateName: "shop_order_placed",
    variables: { shop_order_id: orderId },
    ...email,
  })) === "sent";
}

/** Public Shop page: tell the studio about an order the buyer will pay directly. Safe to call more than once. */
export async function notifyStudioShopOrderSentIn(service: SupabaseClient, orderId: string): Promise<boolean> {
  const l = await load(service, orderId);
  if (!l || !l.order.pay_by_cash || l.order.status !== "awaiting_payment") return false;
  const key = `shop_order:${orderId}:sent_in`;
  if (await announcementAlreadySent(service, l.order.tenant_id, key)) return false;
  const to = String(l.tenant.contact_email ?? "").trim();
  if (!to) return false;
  const email = buildStudioShopOrderSentInEmail({
    language: lang(l.tenant),
    buyerName: l.order.contact_name ?? l.forName,
    buyerEmail: l.order.contact_email ?? "",
    buyerPhone: l.order.contact_phone,
    totalFormatted: money(l),
    lines: l.lines,
    shopUrl: `${baseUrl(l.tenant)}/admin/shop/studio`,
  });
  return (await sendLoggedAnnouncementOnce(service, {
    tenant: l.tenant,
    tenantId: l.order.tenant_id,
    to,
    personId: null,
    key,
    templateName: "shop_order_sent_in",
    variables: { shop_order_id: orderId },
    ...email,
  })) === "sent";
}
