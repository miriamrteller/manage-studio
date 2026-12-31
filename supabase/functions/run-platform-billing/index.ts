import { handleOptions, jsonResponse } from "../_shared/edge-runtime/cors.ts";
import { rejectUnlessCron } from "../_shared/edge-runtime/cron-auth.ts";
import { createServiceClient, requireAuthUser } from "../_shared/edge-runtime/supabase.ts";
import { EmailBouncedError, sendHtmlEmail } from "../_shared/email-client.ts";
import { withMonitoring } from "../_shared/monitoring.ts";
import { declineEmail, type DeclineEmail, runPlatformBilling } from "../_shared/payments/takbull/platform-billing-charge.ts";
import { tenantBaseUrl, tenantBaseUrlFor } from "../_shared/tenant-url.ts";
import { retryCardCheckRefunds } from "../_shared/payments/takbull/platform-card-check.ts";
import { alertCardCheckRefundFailed } from "../_shared/payments/takbull/platform-alerts.ts";
import { retrySetupRefunds, runSetupOffers } from "../_shared/payments/takbull/platform-setup-offer.ts";
import { setupOfferDeps } from "../_shared/payments/takbull/platform-setup-offer-send.ts";
import { renewalReminderEmail, runRenewalReminders, type RenewalDue } from "../_shared/payments/takbull/platform-renewal-reminder.ts";
import { runTrialEmails, trialEmail, type TrialEmailStage } from "../_shared/platform-trial-emails.ts";
import { pauseEmail, type PauseEmail, type PauseReason, runPauseEmails } from "../_shared/platform-pause-emails.ts";
import { runSignupReminders } from "../_shared/signup-reminder.ts";
import { type FounderDue, founderNextEmail, founderOwnerEmail, type FounderOwnerDue, runFounderPrices } from "../_shared/payments/takbull/platform-founder-price.ts";
import { studioFirstPlanPrice } from "../_shared/payments/takbull/platform-billing.ts";
import { sendFounderInvitations } from "../_shared/founder-invitations.ts";
import { OPALSWIFT_CONTACT_EMAIL } from "../_shared/email-dist/poweredBy.js";
import { languageOf } from "../_shared/email-dist/i18n/languages.js";
import { studioDate } from "../_shared/email-dist/studioTime.js";
import { runStudioDeletion } from "../_shared/studio-deletion.ts";
import { handleFilesLink } from "../_shared/studio-files-link.ts";
import { cloudflareSaas } from "../_shared/custom-domain/cloudflare.ts";

/**
 * OpalSwift's own billing, step B3: the monthly charge on each studio's saved card
 * (_shared/payments/takbull/platform-billing-charge.ts).
 *
 * - Daily pg_cron job (x-cron-secret / Bearer CRON_SECRET): every due studio.
 * - The platform owner (super_admin JWT) with { tenant_id }: "Charge now (testing)" in
 *   Platform → Billing, for that studio only, without waiting for its date.
 * - The platform owner with { action: "invite_founders", place_ids }: emails founder places
 *   (_shared/founder-invitations.ts) and answers what happened to each. Charges nothing.
 * Either way nothing is charged unless the owner switched charging on, and a month already
 * paid is never charged again. The daily run also sends the trial-end emails
 * (_shared/platform-trial-emails.ts), the one reminder to people who left an email on the website
 * (_shared/signup-reminder.ts), the yearly renewal reminders
 * (platform-renewal-reminder.ts) and runs the set-up offer (platform-setup-offer.ts).
 */
Deno.serve(withMonitoring("run-platform-billing", async (req) => {
  const options = handleOptions(req);
  if (options) return options;
  if (req.method !== "POST") return jsonResponse({ error: "Method not allowed" }, 405);

  const service = createServiceClient();
  // The private link to a studio's files: no sign-in (the studio may be closed); the link and an
  // emailed code are the check (_shared/studio-files-link.ts).
  const files = new URL(req.url).searchParams.get("files");
  if (files === "code" || files === "get") {
    const answer = await handleFilesLink(service, files, await req.json().catch(() => null), { send: sendDeletionEmail });
    return jsonResponse(answer.body, answer.status);
  }
  let tenantId: string | undefined;
  if (req.headers.get("x-cron-secret")) {
    const denied = rejectUnlessCron(req);
    if (denied) return denied;
  } else {
    const auth = await requireAuthUser(req);
    if ("error" in auth) {
      // Not a signed-in user: maybe the cron secret sent as a Bearer token.
      const denied = rejectUnlessCron(req);
      if (denied) return denied;
    } else {
      const { data: profile } = await service.from("user_profiles").select("role").eq("id", auth.user.id).single();
      if (!Array.isArray(profile?.role) || !profile.role.includes("super_admin")) {
        return jsonResponse({ error: "platform owner only" }, 403);
      }
      const body = await req.json().catch(() => null) as { tenant_id?: unknown; action?: unknown; place_ids?: unknown } | null;
      if (body?.action === "invite_founders") return await inviteFounders(service, body.place_ids);
      if (body?.action === "studio_copy_link") return await studioCopyLink(service, (body as { files_id?: unknown }).files_id);
      if (typeof body?.tenant_id !== "string" || !body.tenant_id) return jsonResponse({ error: "tenant_id is required" }, 400);
      tenantId = body.tenant_id;
    }
  }

  // Card checks (Change card) whose ₪1 refund failed are tried again, whether or not charging
  // is switched on.
  if (!tenantId) {
    try {
      const retried = await retryCardCheckRefunds(service, { alert: alertCardCheckRefundFailed });
      if (retried.refunded || retried.failed) console.log("run-platform-billing: card check refunds", retried);
    } catch (err) {
      console.error("run-platform-billing: card check refunds failed", err);
    }
  }

  // Set-up offer: offers that ran out pass to the next paying studio; failed refunds retried.
  if (!tenantId) {
    try {
      const deps = setupOfferDeps(service);
      const offers = await runSetupOffers(service, deps);
      const refunds = await retrySetupRefunds(service, deps);
      if (offers.offered || offers.refunds || refunds.refunded || refunds.failed) console.log("run-platform-billing: set-up offer", offers, refunds);
    } catch (err) {
      console.error("run-platform-billing: set-up offer failed", err);
    }
  }

  // Founder prices ending: the owner chooses the next price, the founder is told it (before any
  // charge today, so a price never rises untold).
  if (!tenantId) {
    try {
      const founders = await runFounderPrices(service, {
        sendOwner: (due) => sendFounderOwnerReminder(service, due),
        sendFounder: (due) => sendFounderNextPrice(service, due),
      });
      if (founders.owner || founders.founders) console.log("run-platform-billing: founder prices", founders);
    } catch (err) {
      console.error("run-platform-billing: founder prices failed", err);
    }
  }

  // Yearly plans renewing in 2 weeks: the amount, the date and how to cancel.
  if (!tenantId) {
    try {
      const reminders = await runRenewalReminders(service, { send: (due) => sendRenewalReminders(service, due) });
      if (reminders.sent) console.log(`run-platform-billing: ${reminders.sent} renewal reminder(s) sent`);
    } catch (err) {
      console.error("run-platform-billing: renewal reminders failed", err);
    }
  }

  // Trial-end emails ride on the same daily run (not on "Charge now"), whether or not charging
  // is switched on.
  if (!tenantId) {
    try {
      const trial = await runTrialEmails(service, { send: (id, stage, endsAt) => sendTrialEmails(service, id, stage, endsAt) });
      if (trial.sent) console.log(`run-platform-billing: ${trial.sent} trial email(s) sent`);
    } catch (err) {
      console.error("run-platform-billing: trial emails failed", err);
    }
  }

  // The gentle pause steps' emails (owner, 31 Dec 2026), for every studio that stopped paying.
  if (!tenantId) {
    try {
      const pause = await runPauseEmails(service, { send: (id, email, reason, stoppedAt) => sendPauseEmails(service, id, email, reason, stoppedAt) });
      if (pause.sent) console.log(`run-platform-billing: ${pause.sent} pause email(s) sent`);
    } catch (err) {
      console.error("run-platform-billing: pause emails failed", err);
    }
  }

  // Studios that stopped paying: warning emails, their files, closing, and deleting for good
  // (owner, 31 Dec 2026). Each studio on its own; the database checks every step again.
  if (!tenantId) {
    try {
      const deletion = await runStudioDeletion(service, studioDeletionDeps(service));
      if (Object.keys(deletion).length) console.log("run-platform-billing: studio deletion", deletion);
    } catch (err) {
      console.error("run-platform-billing: studio deletion failed", err);
    }
  }

  const result = await runPlatformBilling(
    service,
    tenantId ? { tenantId, force: true } : {},
    { notifyDeclined: (email) => sendDeclineEmails(service, email) },
  );
  // People who left an email on opalswift.com, ticked news, and haven't opened a studio: one
  // reminder, the day after. After the charges, so a slow email never holds them up.
  if (!tenantId) {
    try {
      const from = Deno.env.get("NOTIFICATION_FROM_EMAIL")?.trim();
      if (!from) throw new Error("NOTIFICATION_FROM_EMAIL is not set");
      const reminders = await runSignupReminders(service, { from });
      if (reminders.sent || reminders.failed) console.log("run-platform-billing: sign-up reminders", reminders);
    } catch (err) {
      console.error("run-platform-billing: sign-up reminders failed", err);
    }
  }

  if (!result.ok) return jsonResponse({ ok: false, code: result.code }, tenantId ? 409 : 200);
  const counts: Record<string, number> = {};
  for (const s of result.studios) counts[s.result] = (counts[s.result] ?? 0) + 1;
  return jsonResponse({ ok: true, counts, studios: tenantId ? result.studios : undefined });
}));

/** "Send invitations" in Platform → Billing: each place's email, for those who agreed to our emails. */
async function inviteFounders(service: ReturnType<typeof createServiceClient>, placeIds: unknown): Promise<Response> {
  const ids = Array.isArray(placeIds) ? placeIds.filter((id): id is string => typeof id === "string").slice(0, 50) : [];
  if (!ids.length) return jsonResponse({ error: "place_ids is required" }, 400);
  const from = Deno.env.get("NOTIFICATION_FROM_EMAIL")?.trim();
  if (!from) return jsonResponse({ ok: false, code: "not_configured" }, 500);
  const results = await sendFounderInvitations(service, ids, {
    send: (m) => sendHtmlEmail({ ...m, from, replyTo: OPALSWIFT_CONTACT_EMAIL }),
  });
  return jsonResponse({ ok: true, results });
}

/** Emails each admin of the studio, from OpalSwift, in their own language. */
async function sendDeclineEmails(service: ReturnType<typeof createServiceClient>, email: DeclineEmail): Promise<void> {
  const from = Deno.env.get("NOTIFICATION_FROM_EMAIL")?.trim();
  if (!from) {
    console.error("run-platform-billing: NOTIFICATION_FROM_EMAIL is not set; decline email not sent");
    return;
  }
  // The email says "just reply": replies go to a person (hello@), not the support box.
  const replyTo = OPALSWIFT_CONTACT_EMAIL;
  const [{ data: tenant }, { data: admins }] = await Promise.all([
    service.from("tenants").select("name, language_default").eq("id", email.tenantId).single(),
    service.from("user_profiles").select("email, language").eq("tenant_id", email.tenantId).contains("role", ["tenant_admin"]).eq("is_platform_support", false),
  ]);
  const settingsUrl = `${(await tenantBaseUrlFor(service, email.tenantId)).replace(/\/+$/, "")}/admin/setup/payments`;
  for (const admin of (admins ?? []) as Array<{ email: string | null; language: string | null }>) {
    if (!admin.email) continue;
    const language = languageOf(admin.language ?? tenant?.language_default, "he");
    const message = declineEmail({
      language,
      studioName: (tenant?.name as string | undefined) ?? "",
      amountAgorot: email.amountAgorot,
      nextTryOn: email.nextTryOn,
      dueOn: email.dueOn,
      settingsUrl,
    });
    await sendHtmlEmail({ to: admin.email, from, replyTo, subject: message.subject, html: message.html });
  }
}

/** Emails each admin of the studio about the end of its free trial, in their own language. */
async function sendTrialEmails(
  service: ReturnType<typeof createServiceClient>,
  tenantId: string,
  stage: TrialEmailStage,
  trialEndsAt: string,
): Promise<void> {
  const from = Deno.env.get("NOTIFICATION_FROM_EMAIL")?.trim();
  if (!from) throw new Error("NOTIFICATION_FROM_EMAIL is not set");
  // The email says "just reply": replies go to a person (hello@), not the support box.
  const replyTo = OPALSWIFT_CONTACT_EMAIL;
  const [{ data: tenant }, { data: admins }] = await Promise.all([
    service.from("tenants").select("name, language_default").eq("id", tenantId).single(),
    service.from("user_profiles").select("email, language").eq("tenant_id", tenantId).contains("role", ["tenant_admin"]).eq("is_platform_support", false),
  ]);
  const price = await studioFirstPlanPrice(service, { tenantId, today: studioDate(), trialEndsAt });
  const planUrl = `${(await tenantBaseUrlFor(service, tenantId)).replace(/\/+$/, "")}/admin/settings/payments`;
  for (const admin of (admins ?? []) as Array<{ email: string | null; language: string | null }>) {
    if (!admin.email) continue;
    const message = trialEmail({
      stage,
      language: languageOf(admin.language ?? tenant?.language_default, "he"),
      studioName: (tenant?.name as string | undefined) ?? "",
      trialEndsAt,
      planUrl,
      price,
    });
    await sendHtmlEmail({ to: admin.email, from, replyTo, subject: message.subject, html: message.html });
  }
}

/** Emails each admin of the studio about the next gentle pause step, in their own language. */
async function sendPauseEmails(
  service: ReturnType<typeof createServiceClient>,
  tenantId: string,
  email: PauseEmail,
  reason: PauseReason,
  stoppedAt: number,
): Promise<void> {
  const from = Deno.env.get("NOTIFICATION_FROM_EMAIL")?.trim();
  if (!from) throw new Error("NOTIFICATION_FROM_EMAIL is not set");
  const [{ data: tenant, error: tenantError }, { data: admins, error: adminsError }] = await Promise.all([
    service.from("tenants").select("name, language_default").eq("id", tenantId).single(),
    // ok(no-limit): a studio's admins, a handful at most (the same read as the other emails here).
    service.from("user_profiles").select("email, language").eq("tenant_id", tenantId).contains("role", ["tenant_admin"]).eq("is_platform_support", false),
  ]);
  if (tenantError) throw new Error(tenantError.message);
  if (adminsError) throw new Error(adminsError.message);
  const planUrl = `${(await tenantBaseUrlFor(service, tenantId)).replace(/\/+$/, "")}/admin/settings/payments`;
  for (const admin of (admins ?? []) as Array<{ email: string | null; language: string | null }>) {
    if (!admin.email) continue;
    const message = pauseEmail({
      email,
      reason,
      language: languageOf(admin.language ?? tenant?.language_default, "he"),
      studioName: (tenant?.name as string | undefined) ?? "",
      stoppedAt,
      planUrl,
    });
    // "Just reply": replies go to a person (hello@).
    await sendHtmlEmail({ to: admin.email, from, replyTo: OPALSWIFT_CONTACT_EMAIL, subject: message.subject, html: message.html });
  }
}

/** Emails each admin of the studio that its yearly plan renews soon, in their own language. */
async function sendRenewalReminders(service: ReturnType<typeof createServiceClient>, due: RenewalDue): Promise<void> {
  const from = Deno.env.get("NOTIFICATION_FROM_EMAIL")?.trim();
  if (!from) throw new Error("NOTIFICATION_FROM_EMAIL is not set");
  const replyTo = Deno.env.get("SUPPORT_EMAIL")?.trim() || "support@opalswift.com";
  const [{ data: tenant }, { data: admins }] = await Promise.all([
    service.from("tenants").select("name, language_default").eq("id", due.tenantId).single(),
    service.from("user_profiles").select("email, language").eq("tenant_id", due.tenantId).contains("role", ["tenant_admin"]).eq("is_platform_support", false),
  ]);
  const planUrl = `${(await tenantBaseUrlFor(service, due.tenantId)).replace(/\/+$/, "")}/admin/settings/payments`;
  for (const admin of (admins ?? []) as Array<{ email: string | null; language: string | null }>) {
    if (!admin.email) continue;
    const message = renewalReminderEmail({
      kind: due.kind,
      language: languageOf(admin.language ?? tenant?.language_default, "he"),
      studioName: (tenant?.name as string | undefined) ?? "",
      renewsOn: due.renewsOn,
      amountAgorot: due.amountAgorot,
      last4: due.last4,
      planUrl,
    });
    await sendHtmlEmail({ to: admin.email, from, replyTo, subject: message.subject, html: message.html });
  }
}

/** Tells OpalSwift (SUPPORT_EMAIL) to choose a founder's next price, with the soft step ready. */
async function sendFounderOwnerReminder(service: ReturnType<typeof createServiceClient>, due: FounderOwnerDue): Promise<void> {
  const from = Deno.env.get("NOTIFICATION_FROM_EMAIL")?.trim();
  if (!from) throw new Error("NOTIFICATION_FROM_EMAIL is not set");
  const to = Deno.env.get("SUPPORT_EMAIL")?.trim() || "support@opalswift.com";
  const { data: tenant } = await service.from("tenants").select("name").eq("id", due.tenantId).single();
  const message = founderOwnerEmail({
    language: "en",
    studioName: (tenant?.name as string | undefined) ?? "",
    currentAgorot: due.currentAgorot,
    endsOn: due.endsOn,
    tellOn: due.tellOn,
    step: due.step,
    chooseUrl: `${tenantBaseUrl("hq").replace(/\/+$/, "")}/platform/billing?founder=${encodeURIComponent(due.tenantId)}`,
  });
  await sendHtmlEmail({ to, from, subject: message.subject, html: message.html });
}

/** Emails each admin of a founder studio its next price, in their own language. */
async function sendFounderNextPrice(service: ReturnType<typeof createServiceClient>, due: FounderDue): Promise<number> {
  const from = Deno.env.get("NOTIFICATION_FROM_EMAIL")?.trim();
  if (!from) throw new Error("NOTIFICATION_FROM_EMAIL is not set");
  const replyTo = Deno.env.get("SUPPORT_EMAIL")?.trim() || "support@opalswift.com";
  const [{ data: tenant }, { data: admins }] = await Promise.all([
    service.from("tenants").select("name, language_default").eq("id", due.tenantId).single(),
    service.from("user_profiles").select("email, language").eq("tenant_id", due.tenantId).contains("role", ["tenant_admin"]).eq("is_platform_support", false),
  ]);
  const planUrl = `${(await tenantBaseUrlFor(service, due.tenantId)).replace(/\/+$/, "")}/admin/settings/payments`;
  let sent = 0;
  for (const admin of (admins ?? []) as Array<{ email: string | null; language: string | null }>) {
    if (!admin.email) continue;
    const message = founderNextEmail({
      language: languageOf(admin.language ?? tenant?.language_default, "he"),
      studioName: (tenant?.name as string | undefined) ?? "",
      currentAgorot: due.currentAgorot,
      endsOn: due.endsOn,
      next: due.next,
      last4: due.last4,
      planUrl,
    });
    await sendHtmlEmail({ to: admin.email, from, replyTo, subject: message.subject, html: message.html });
    sent += 1;
  }
  return sent;
}

/** Sends one email for the deletion steps; false when it bounced. Replies go to a person (hello@). */
async function sendDeletionEmail(message: { to: string; subject: string; html: string; attachment?: { filename: string; content: Uint8Array } }): Promise<boolean> {
  const from = Deno.env.get("NOTIFICATION_FROM_EMAIL")?.trim();
  if (!from) throw new Error("NOTIFICATION_FROM_EMAIL is not set");
  try {
    const result = await sendHtmlEmail({
      to: message.to,
      from,
      replyTo: OPALSWIFT_CONTACT_EMAIL,
      subject: message.subject,
      html: message.html,
      attachments: message.attachment ? [{ ...message.attachment, contentType: "application/zip" }] : undefined,
    });
    // Only a confirmed delivery counts (owner, 31 Dec 2026: not delivered = held).
    return result.delivered.length > 0;
  } catch (err) {
    if (err instanceof EmailBouncedError) return false;
    throw err;
  }
}

function studioDeletionDeps(service: ReturnType<typeof createServiceClient>) {
  // The files page is on OpalSwift's own address: the studio's own goes when it is deleted,
  // and the link works for 30 days after closing.
  const appUrl = tenantBaseUrl("app");
  return {
    async admins(tenantId: string) {
      // ok(no-limit): a studio's admins, a handful at most (the same read as the other emails here).
      const { data, error } = await service.from("user_profiles").select("email, language")
        .eq("tenant_id", tenantId).contains("role", ["tenant_admin"]).eq("is_platform_support", false);
      if (error) throw new Error(error.message);
      return ((data ?? []) as Array<{ email: string | null; language: string | null }>)
        .filter((a): a is { email: string; language: string | null } => !!a.email);
    },
    async planUrl(tenantId: string) {
      return `${(await tenantBaseUrlFor(service, tenantId)).replace(/\/+$/, "")}/admin/settings/payments`;
    },
    filesUrl: (token: string) => `${appUrl}/files#${token}`,
    send: sendDeletionEmail,
    async tellOwner(tenantId: string, studioName: string, why: string) {
      const from = Deno.env.get("NOTIFICATION_FROM_EMAIL")?.trim();
      const to = Deno.env.get("SUPPORT_EMAIL")?.trim() || "support@opalswift.com";
      if (!from) throw new Error("NOTIFICATION_FROM_EMAIL is not set");
      const esc = (x: string) => x.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] as string);
      await sendHtmlEmail({
        to,
        from,
        subject: "A studio is held: nothing will be deleted",
        html: `<p>${esc(why)}</p><ul><li>Studio: ${esc(studioName)}</li><li>Studio id: ${esc(tenantId)}</li></ul>`
          + `<p>See Platform → Billing → Due to be deleted.</p>`,
      });
    },
    async removeCustomDomain(tenantId: string) {
      // ok(no-limit): one studio has at most a few custom web addresses, and every one must go
      const { data, error } = await service.from("tenant_custom_domains").select("cf_hostname_id").eq("tenant_id", tenantId);
      if (error) throw new Error(error.message);
      const ids = ((data ?? []) as Array<{ cf_hostname_id: string | null }>).map((d) => d.cf_hostname_id).filter((x): x is string => !!x);
      if (!ids.length) return;
      const token = Deno.env.get("CLOUDFLARE_SAAS_API_TOKEN") ?? "";
      const zoneId = Deno.env.get("CLOUDFLARE_SAAS_ZONE_ID") ?? "";
      if (!token || !zoneId) throw new Error("custom domain removal is not set up");
      const cf = cloudflareSaas({ token, zoneId });
      for (const id of ids) await cf.remove(id);
    },
  };
}

/** Platform → Billing: a 5-minute link to a studio's encrypted copy, for HQ only. Logged. */
async function studioCopyLink(service: ReturnType<typeof createServiceClient>, filesId: unknown): Promise<Response> {
  if (typeof filesId !== "string" || !/^[0-9a-f-]{36}$/.test(filesId)) return jsonResponse({ error: "files_id is required" }, 400);
  const { data, error } = await service.from("studio_files").select("id, copy_path, copy_deleted_at").eq("id", filesId).maybeSingle();
  if (error) throw new Error(error.message);
  if (!data || data.copy_deleted_at) return jsonResponse({ error: "not found" }, 404);
  const { data: signed, error: signError } = await service.storage.from("studio-copies").createSignedUrl(data.copy_path as string, 300, { download: true });
  if (signError || !signed?.signedUrl) throw new Error(signError?.message ?? "no link");
  const { error: logError } = await service.from("studio_files_events").insert({ files_id: data.id, kind: "copy_download" });
  if (logError) throw new Error(logError.message);
  return jsonResponse({ url: signed.signedUrl });
}
