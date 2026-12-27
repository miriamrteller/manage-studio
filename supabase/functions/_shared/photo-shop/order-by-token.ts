// deno-lint-ignore-file no-explicit-any
import { loadJobPaymentRequestByToken } from "../jobs/load-request.ts";

/**
 * A photo order found by its payment request's secure token (the /pay link's token), for the
 * order's payment page opened from an email with no sign-in (owner, 23 Dec 2026: fewest steps
 * to payment, signed links). The token opens this one order and its payment only: never the
 * shoot's gallery or downloads, which stay behind sign-in (no delivery_url here).
 */
export interface PhotoOrderByToken {
  engagementId: string;
  orderId: string;
  personId: string;
  tenantId: string;
  /** The same shape get_client_photo_shop gives each order, without the download link. */
  order: Record<string, unknown>;
}

const ORDER_COLUMNS =
  "id, engagement_id, person_id, tenant_id, status, photo_count, product_count, included_count, total_minor, " +
  "currency, created_at, paid_at, delivered_at, pay_by_cash";

export async function photoOrderByToken(
  service: { from: (t: string) => any },
  token: string,
): Promise<PhotoOrderByToken | null> {
  const request = await loadJobPaymentRequestByToken(service as any, token);
  if (!request) return null;
  const { data: o } = await service
    .from("job_photo_orders")
    .select(ORDER_COLUMNS)
    .eq("job_payment_request_id", request.id)
    .maybeSingle();
  if (!o || o.status === "cancelled") return null;
  return {
    engagementId: o.engagement_id as string,
    orderId: o.id as string,
    personId: o.person_id as string,
    tenantId: o.tenant_id as string,
    order: {
      id: o.id,
      status: o.status,
      photo_count: o.photo_count,
      product_count: o.product_count,
      included_count: o.included_count,
      total_minor: o.total_minor,
      currency: o.currency,
      created_at: o.created_at,
      paid_at: o.paid_at,
      delivered_at: o.delivered_at,
      pay_token: o.status === "awaiting_payment" ? token.trim() : null,
      pay_by_cash: o.pay_by_cash,
      delivery_url: null,
    },
  };
}
