/**
 * A guest signs up for a class with an email the studio already has (bug 24 Dec 2026: a
 * returning guest who had not finished paying was told to sign in, and could not reach
 * payment). Owner rule: nothing may block a client from paying.
 *
 * Privacy: whoever typed the email may not be its owner, so nothing about the studio's
 * record is shown in the browser. The place is made (or found) on the record behind that
 * email and its payment link goes to that email only: the person who owns the inbox opens
 * it and lands straight on their own payment, with nothing to fill in again and no sign-in.
 * The browser always gets the same answer, whether or not anything was sent.
 */
import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";
import { LINK_RESEND_COOLDOWN_MINUTES } from "./email-dist/linkStopped.js";
import { sendEnrolmentPayLink } from "./enrolment-link-send.ts";
import { ensureClientLogin, escapeLike, normaliseEmail } from "./client-login.ts";
import { rememberClientLanguage } from "./resolve-email-language.ts";
import { tenantBaseUrlFor } from "./tenant-url.ts";
import { matchExistingChild, type PersonRow } from "./known-email-match.ts";

export interface KnownEmailInput {
  email: string;
  /** A child enrolled by a parent. Left out when an adult enrols themselves. */
  student?: { name: string; dateOfBirth: string } | null;
  offeringId: string;
  seasonId: string;
  clientLanguage?: string;
}

/**
 * Makes or finds the place on the record behind `email` and emails its payment link there.
 * Returns what happened, for the audit log only; the caller never shows it to the browser.
 */
export async function continueWithKnownEmail(
  service: SupabaseClient,
  tenantId: string,
  input: KnownEmailInput,
): Promise<"sent" | "no_record" | "settled" | "cooldown" | "email_failed" | "invalid"> {
  const email = normaliseEmail(input.email);
  if (!email || !input.offeringId || !input.seasonId) return "invalid";

  const [{ data: offering }, { data: season }] = await Promise.all([
    service.from("offerings").select("id").eq("id", input.offeringId).eq("tenant_id", tenantId).maybeSingle(),
    service.from("seasons").select("id").eq("id", input.seasonId).eq("tenant_id", tenantId).maybeSingle(),
  ]);
  if (!offering || !season) return "invalid";

  const { data: holders } = await service
    .from("people")
    .select("id, name, date_of_birth, account_id")
    .eq("tenant_id", tenantId)
    .ilike("email", escapeLike(email))
    .limit(1);
  const holder = (holders as PersonRow[] | null)?.[0];
  if (!holder) return "no_record";

  let studentId = holder.id;
  if (input.student) {
    const accountId = await familyAccountFor(service, tenantId, holder);
    const { data: children } = await service
      .from("people")
      .select("id, name, date_of_birth, account_id")
      .eq("tenant_id", tenantId)
      .eq("account_id", accountId)
      .neq("id", holder.id);
    const match = matchExistingChild((children as PersonRow[] | null) ?? [], input.student);
    if (match) {
      studentId = match.id;
    } else {
      const { data: child, error } = await service
        .from("people")
        .insert({
          tenant_id: tenantId,
          name: input.student.name.trim(),
          date_of_birth: input.student.dateOfBirth,
          account_id: accountId,
          status: "active",
        })
        .select("id")
        .single();
      if (error || !child) throw error ?? new Error("Failed to add the child");
      studentId = child.id as string;
    }
  }

  const engagement = await findOrCreatePendingPlace(service, tenantId, {
    studentId,
    payerId: holder.id,
    offeringId: input.offeringId,
    seasonId: input.seasonId,
    clientLanguage: input.clientLanguage,
  });
  // Already paid (or otherwise settled): nothing to pay, nothing to send.
  if (engagement.status !== "pending_payment") return "settled";

  // The same place is emailed at most once every few minutes, however often the form is sent.
  const since = new Date(Date.now() - LINK_RESEND_COOLDOWN_MINUTES * 60 * 1000).toISOString();
  const { data: recent } = await service
    .from("audit_log")
    .select("id")
    .eq("tenant_id", tenantId)
    .eq("action", "client.known_email_link_sent")
    .eq("entity_type", "engagement")
    .eq("entity_id", engagement.id)
    .gte("created_at", since)
    .limit(1)
    .maybeSingle();
  if (recent?.id) return "cooldown";

  // Every booked client gets a login; never in the way of paying.
  try {
    await ensureClientLogin(service, { tenantId, email });
  } catch (err) {
    console.error("[known-email-enrolment] client login:", err instanceof Error ? err.message : err);
  }

  const { data: student } = await service
    .from("people")
    .select("name")
    .eq("id", studentId)
    .eq("tenant_id", tenantId)
    .maybeSingle();
  const studentName = (student?.name as string | undefined) ?? holder.name ?? "";

  const { emailSent, emailError } = await sendEnrolmentPayLink(service, {
    tenantId,
    engagement: { id: engagement.id, person_id: studentId, offering_id: input.offeringId },
    recipientEmail: email,
    recipientName: holder.name ?? studentName,
    studentName,
    // The client's own studio address, never the platform's.
    appBaseUrl: await tenantBaseUrlFor(service, tenantId),
  });

  await service.from("audit_log").insert({
    tenant_id: tenantId,
    actor_id: null,
    actor_email: null,
    action: "client.known_email_link_sent",
    entity_type: "engagement",
    entity_id: engagement.id,
    after_state: { outcome: emailSent ? "sent" : "email_failed", email_error: emailError },
  });
  return emailSent ? "sent" : "email_failed";
}

/** The family account the holder pays for, made if the record has none yet. */
async function familyAccountFor(service: SupabaseClient, tenantId: string, holder: PersonRow): Promise<string> {
  const { data: member } = await service
    .from("account_members")
    .select("account_id")
    .eq("tenant_id", tenantId)
    .eq("person_id", holder.id)
    .eq("role", "account_holder")
    .limit(1)
    .maybeSingle();
  if (member?.account_id) return member.account_id as string;

  const { data: owned } = await service
    .from("accounts")
    .select("id")
    .eq("tenant_id", tenantId)
    .eq("person_id", holder.id)
    .limit(1)
    .maybeSingle();
  if (owned?.id) return owned.id as string;

  const { data: account, error } = await service
    .from("accounts")
    .insert({ tenant_id: tenantId, name: `${(holder.name ?? "").trim()} family`.trim(), person_id: holder.id })
    .select("id")
    .single();
  if (error || !account) throw error ?? new Error("Failed to make the family account");
  const { error: memberError } = await service.from("account_members").insert({
    tenant_id: tenantId,
    account_id: account.id,
    person_id: holder.id,
    role: "account_holder",
    user_profile_id: null,
  });
  if (memberError) throw memberError;
  return account.id as string;
}

/**
 * Finds or makes a guest's unpaid place: the same row for the same child, class and term, so a
 * second try never makes a second place. Same steps as create-enrolment-intake's create_engagement.
 */
export async function findOrCreatePendingPlace(
  service: SupabaseClient,
  tenantId: string,
  input: { studentId: string; payerId: string; offeringId: string; seasonId: string; clientLanguage?: string },
): Promise<{ id: string; status: string; created: boolean }> {
  const { data: existing } = await service
    .from("engagements")
    .select("id, status")
    .eq("tenant_id", tenantId)
    .eq("person_id", input.studentId)
    .eq("offering_id", input.offeringId)
    .eq("season_id", input.seasonId)
    .maybeSingle();
  if (existing) return { id: existing.id as string, status: existing.status as string, created: false };

  // Emails to this family go out in the language they enrolled in.
  await Promise.all([...new Set([input.studentId, input.payerId])].map((personId) =>
    rememberClientLanguage(service, { tenantId, personId, language: input.clientLanguage })
  ));

  let billingAccountId: string;
  const { data: existingBilling } = await service
    .from("billing_accounts")
    .select("id")
    .eq("tenant_id", tenantId)
    .eq("person_id", input.payerId)
    .eq("status", "active")
    .limit(1)
    .maybeSingle();
  if (existingBilling?.id) {
    billingAccountId = existingBilling.id as string;
  } else {
    const { data: newBilling, error: billingError } = await service
      .from("billing_accounts")
      .insert({ tenant_id: tenantId, person_id: input.payerId, status: "active" })
      .select("id")
      .single();
    if (billingError || !newBilling) throw billingError ?? new Error("Failed to create billing account");
    billingAccountId = newBilling.id as string;
  }

  const { data: engagement, error } = await service
    .from("engagements")
    .insert({
      tenant_id: tenantId,
      person_id: input.studentId,
      offering_id: input.offeringId,
      season_id: input.seasonId,
      billing_account_id: billingAccountId,
      status: "pending_payment",
    })
    .select("id, status")
    .single();
  if (error || !engagement) throw error ?? new Error("Failed to create engagement");
  return { id: engagement.id as string, status: engagement.status as string, created: true };
}
