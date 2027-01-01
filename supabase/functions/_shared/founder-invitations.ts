import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";
import { buildFounderInvitation, founderCallLink, founderLink, type InvitationResult } from "./email-dist/founderInvitation.js";
import { PLATFORM_HQ_SUBDOMAIN } from "./email-dist/platformPlan.js";
import { loadMarketingFooterContext } from "./marketing.ts";
import { tenantBaseUrl } from "./tenant-url.ts";
import { signUnsubscribeToken, type UnsubscribeTokenPayload } from "./unsubscribe-token.ts";

/** Where a studio owner signs up and signs in: app.<root>. */
const PLATFORM_APP_SUBDOMAIN = "app";

/**
 * Founder invitations (Platform → Billing, owner 29 Dec 2026). Emails a founder place only to an
 * address whose owner agreed to HQ's marketing emails (Communications Law §30A); every other place
 * answers "no_consent", and the platform owner passes its link on personally.
 */
export interface InvitationDeps {
  send(message: { to: string; subject: string; html: string; text: string }): Promise<{ id?: string | null }>;
  signToken?: (service: SupabaseClient, payload: UnsubscribeTokenPayload) => Promise<string>;
}

interface Place {
  id: string;
  code: string;
  email: string;
  monthly_agorot: number;
  last_day: string;
  coupon_id: string | null;
  ended_at: string | null;
  step_agorot?: number | null;
  step_months?: number | null;
  free_until?: string | null;
}

export async function sendFounderInvitations(
  service: SupabaseClient,
  placeIds: readonly string[],
  deps: InvitationDeps,
): Promise<Record<string, InvitationResult>> {
  const out: Record<string, InvitationResult> = {};
  const [{ data: places, error }, { data: offer }, { data: hq }] = await Promise.all([
    service.from("platform_private_codes").select("id, code, email, monthly_agorot, last_day, coupon_id, ended_at, step_agorot, step_months, free_until").in("id", [...placeIds]),
    service.from("platform_private_offer").select("places").maybeSingle(),
    service.from("tenants").select("id, name").eq("subdomain", PLATFORM_HQ_SUBDOMAIN).maybeSingle(),
  ]);
  if (error) throw new Error(error.message);
  if (!offer || !hq?.id) throw new Error("founder places are not set up");
  const footer = await loadMarketingFooterContext(service, hq.id as string);
  const call = await bookableSetupCall(service);
  const details = ["OpalSwift", footer.address, footer.phone].filter(Boolean).join(", ");

  for (const place of (places ?? []) as Place[]) {
    if (place.ended_at) {
      out[place.id] = "ended";
      continue;
    }
    try {
      const { data: agreed, error: consentError } = await service.rpc("marketing_optin_by_email", { p_tenant_id: hq.id, p_email: place.email });
      if (consentError) throw new Error(consentError.message);
      const who = ((agreed ?? []) as Array<{ person_id: string | null; lead_id: string | null }>)[0];
      if (!who) {
        out[place.id] = "no_consent";
        continue;
      }
      // "Free until" only when it is true now: not passed, and no studio of theirs is on a plan.
      let freeUntil: string | null = null;
      if (place.free_until) {
        const { data: day, error: dayError } = await service.rpc("founder_invitation_free_until", { p_id: place.id });
        if (dayError) throw new Error(dayError.message);
        freeUntil = (day as string | null) ?? null;
      }
      const token = await (deps.signToken ?? signUnsubscribeToken)(service, {
        v: 1,
        tid: hq.id as string,
        ...(who.person_id ? { pid: who.person_id } : { lid: who.lead_id as string }),
        ch: "email",
      });
      const email = buildFounderInvitation({
        code: place.code,
        monthlyAgorot: place.monthly_agorot,
        step: { step_agorot: place.step_agorot ?? null, step_months: place.step_months ?? null },
        freeCall: place.coupon_id != null,
        callUrl: founderCallLink(tenantBaseUrl(PLATFORM_HQ_SUBDOMAIN), call, place),
        callMinutes: call?.duration_mins ?? null,
        lastDay: place.last_day,
        freeUntil,
        signUpUrl: founderLink(tenantBaseUrl(PLATFORM_APP_SUBDOMAIN), place.code),
        senderDetails: details,
        unsubscribeUrl: `${tenantBaseUrl(footer)}/unsubscribe/${token}`,
      });
      const sent = await deps.send({ to: place.email, ...email });
      const now = new Date().toISOString();
      const { error: markError } = await service.from("platform_private_codes").update({ invited_at: now }).eq("id", place.id);
      if (markError) console.error("founder invitations: sent but not marked", place.id, markError.message);
      const { error: logError } = await service.from("notification_log").insert({
        tenant_id: hq.id,
        recipient_person_id: who.person_id,
        recipient_email: place.email,
        channel: "email",
        template_name: "founder_invitation",
        subject: email.subject,
        status: "sent",
        sent_at: now,
        external_msg_id: sent.id ?? null,
        variables: { place_id: place.id, purpose: "marketing" },
      });
      if (logError) console.error("founder invitations: not logged", place.id, logError.message);
      out[place.id] = "sent";
    } catch (err) {
      console.error("founder invitations: not sent", place.id, err);
      out[place.id] = "failed";
    }
  }
  return out;
}

/**
 * The current set-up call, as HQ's public booking list shows it: null when none is chosen or it
 * isn't on the list. A failed read stops the sending, so no email goes without its link.
 */
async function bookableSetupCall(service: SupabaseClient) {
  const { data: chosen, error } = await service.from("platform_setup_calls").select("offering_id").eq("current", true).maybeSingle();
  if (error) throw new Error(error.message);
  if (!chosen) return null;
  const { data: list, error: listError } = await service.rpc("get_bookable_offerings_by_subdomain", { p_subdomain: PLATFORM_HQ_SUBDOMAIN });
  if (listError) throw new Error(listError.message);
  return ((list ?? []) as Array<{ id: string; online_booking: boolean; booking_closed: boolean | null; duration_mins: number | null }>)
    .find((o) => o.id === chosen.offering_id) ?? null;
}
