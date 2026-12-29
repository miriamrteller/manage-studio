import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";
import { buildEnrolmentPayUrl } from "./enrolment-pay-url.ts";

const DAY = 24 * 3600;

/**
 * The client's own page for one booking: when, where, the video call, change or cancel. A secure
 * link with no sign-in, good until the day after the booking, so it works for every client,
 * also one whose email already has a login at another studio.
 */
export async function bookingPageUrl(
  service: SupabaseClient,
  input: { tenantBase: string; tenantId: string; engagementId: string; email: string; endsAt: string },
): Promise<string | null> {
  try {
    const until = Math.ceil((new Date(input.endsAt).getTime() - Date.now()) / 1000) + DAY;
    const { paymentUrl } = await buildEnrolmentPayUrl(service, {
      appBaseUrl: input.tenantBase,
      engagementId: input.engagementId,
      tenantId: input.tenantId,
      recipientEmail: input.email.trim().toLowerCase(),
      linkTtlSeconds: Math.max(DAY, until),
    });
    return paymentUrl;
  } catch (err) {
    console.error("[booking-page-link]", err instanceof Error ? err.message : err);
    return null;
  }
}
