/**
 * send-waiver-reminder
 *
 * Invoked by pg_cron every 6 hours (see migration comment for schedule setup).
 * Also callable manually by admin as a POST with no body.
 *
 * Responsibilities:
 *   1. Send 5-day-before reminder email (first notice)
 *   2. Send 48-hour-before reminder email (final notice)
 *   3. Past the deadline: a PAID place is kept and made active (owner rule:
 *      the form is an optional step after payment, never a reason to lose a
 *      paid place); the studio sees it in audit_log. An unpaid place is
 *      cancelled as before.
 *
 * Processes LIMIT 100 records per run to avoid Edge Function timeouts.
 * If >100 records are found, it logs a warning — schedule should be made more
 * frequent or batch size increased.
 *
 * Security: invoked via pg_cron net.http_post with the x-cron-secret header.
 * Refuses every request when CRON_SECRET is not set.
 */

import { jsonResponse, internalError } from "../_shared/edge-runtime/cors.ts";
import { rejectUnlessCron } from "../_shared/edge-runtime/cron-auth.ts";
import { resolveEnrolmentNotificationRecipient } from "../_shared/enrolment-recipient.ts";
import { classForChild } from "../_shared/collections/build-dunning-email-context.ts";
import { createServiceClient } from "../_shared/edge-runtime/supabase.ts";
import {
  sendRenderedEmail,
  EMAIL_TEMPLATE_NAMES,
} from "../_shared/email-send.ts";
import {
  resolveTenantSender,
  type TenantSenderInput,
} from "../_shared/notification-from.ts";
import { tenantBaseUrl } from "../_shared/tenant-url.ts";
import { signWaiverToken } from "../_shared/waiver-token.ts";
import { withMonitoring } from "../_shared/monitoring.ts";
import { resolveEmailLanguage } from "../_shared/resolve-email-language.ts";
import { copy } from "../_shared/email-dist/i18n/copy.js";
import { personGetsReminders } from "../_shared/email-dist/personStatus.js";
import { ownWordsVariables } from "../_shared/own-email-words.ts";

const BATCH_LIMIT = 100;

interface PendingEngagement {
  id: string;
  tenant_id: string;
  person_id: string;
  offering_id: string;
  waiver_deadline: string;
  waiver_48h_reminded_at: string | null;
  waiver_5d_reminded_at: string | null;
  people: {
    email: string | null;
    name: string | null;
    account_id: string | null;
    status?: string | null;
  };
  offerings: {
    name: string | null;
  };
  tenants: {
    name: string | null;
    /** The studio's own words for its emails (emailTexts form_reminder). */
    email_texts?: unknown;
    subdomain: string;
    custom_domain?: string | null;
    contact_email: string;
    from_email: string | null;
    from_email_verified_at: string | null;
    language_default: string | null;
    skin?: string | null;
    health_declaration?: boolean | null;
    primary_color: string | null;
    accent_color: string | null;
  };
  payments: PaymentRow[] | PaymentRow | null;
}

interface PaymentRow {
  id: string;
  status: string;
  total_amount_minor: number | null;
  currency: string | null;
}

Deno.serve(withMonitoring("send-waiver-reminder", async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204 });
  }
  if (req.method !== "POST") {
    return jsonResponse({ error: "Method not allowed" }, 405);
  }

  const denied = rejectUnlessCron(req);
  if (denied) return denied;

  const service = createServiceClient();
  const now = new Date();

  // Fetch pending_waiver engagements with deadline set, joined to all needed data
  const { data: engagements, error: fetchError } = await service
    .from("engagements")
    .select(
      `id, tenant_id, person_id, offering_id, waiver_deadline,
       waiver_48h_reminded_at, waiver_5d_reminded_at,
       people ( email, name, account_id, status ),
       offerings ( name ),
       tenants ( name, skin, health_declaration, language_default, email_texts, primary_color, accent_color, subdomain, custom_domain, contact_email, from_email, from_email_verified_at ),
       payments ( id, status, total_amount_minor, currency )`,
    )
    .eq("status", "pending_waiver")
    .not("waiver_deadline", "is", null)
    .limit(BATCH_LIMIT);

  if (fetchError) {
    console.error("[send-waiver-reminder] fetch error:", fetchError);
    return internalError("send-waiver-reminder", fetchError);
  }

  const rows = (engagements ?? []) as unknown as PendingEngagement[];

  if (rows.length === BATCH_LIMIT) {
    console.warn(
      "[send-waiver-reminder] WARNING: query returned BATCH_LIMIT rows — " +
        "there may be more unprocessed records. Consider increasing run frequency.",
    );
  }

  const results: Record<string, string[]> = { cancelled: [], kept_unsigned: [], reminded_5d: [], reminded_48h: [], skipped_inactive: [], errors: [] };

  for (const eng of rows) {
    try {
      const deadline = new Date(eng.waiver_deadline);
      const msUntilDeadline = deadline.getTime() - now.getTime();
      // A child's form goes to the parent (the account holder), not the child's
      // own (usually empty) address, and names the child (owner, 16 Dec 2026).
      const recipient = await resolveEnrolmentNotificationRecipient(service, eng.tenant_id, eng.person_id)
        .catch(() => null);
      // The client's email goes in the client's own language.
      const language = await resolveEmailLanguage(service, {
        tenantId: eng.tenant_id,
        personId: recipient?.personId ?? eng.person_id,
        tenantDefault: eng.tenants?.language_default ?? null,
      });
      const personEmail = recipient?.email ?? eng.people?.email;
      const sender = eng.tenants ? resolveTenantSender(eng.tenants as unknown as TenantSenderInput) : null;
      const recipientName = recipient?.name ?? eng.people?.name ?? "there";
      const isChild = !!recipient && recipient.personId !== eng.person_id;
      const className = isChild
        ? classForChild(eng.offerings?.name ?? copy(language, "waiver_reminder.class_fallback"), eng.people?.name ?? null, language)
        : eng.offerings?.name ?? "your class";
      const schoolName = eng.tenants?.name ?? "Studio";

      // 1. Past deadline.
      if (msUntilDeadline <= 0) {
        const paymentRows = Array.isArray(eng.payments)
          ? eng.payments
          : eng.payments
            ? [eng.payments]
            : [];
        const paidPayment = paymentRows.find(
          (p) => p.status === "succeeded" && (p.total_amount_minor ?? 0) > 0,
        );

        // Paid: keep the place (owner rule: nothing undoes a payment for a
        // missing form). It becomes active; the studio sees it in audit_log.
        if (paidPayment) {
          const { error: keepError } = await service
            .from("engagements")
            .update({ status: "active", waiver_deadline: null, form_missing_since: now.toISOString() })
            .eq("id", eng.id)
            .eq("status", "pending_waiver");
          if (keepError) throw keepError;
          const { error: auditError } = await service.from("audit_log").insert({
            tenant_id: eng.tenant_id,
            action: "waiver_unsigned_place_kept",
            entity_type: "engagement",
            entity_id: eng.id,
            after_state: { payment_id: paidPayment.id, reason: "waiver_deadline_passed" },
          });
          if (auditError) {
            console.error("[send-waiver-reminder] kept-place audit insert failed:", auditError, { engagementId: eng.id });
          }
          results.kept_unsigned.push(eng.id);
          continue;
        }
        const refundNote = copy(language, "waiver_reminder.no_payment");

        // Mark engagement cancelled
        await service
          .from("engagements")
          .update({ status: "cancelled" })
          .eq("id", eng.id);

        // Insert waiver revoked event (extra data goes in metadata JSONB)
        const { error: revokeEventError } = await service.from("waiver_events").insert({
          tenant_id: eng.tenant_id,
          waiver_evidence_id: null,
          event_type: "revoked",
          actor_id: null,
          metadata: {
            person_id: eng.person_id,
            engagement_id: eng.id,
            reason: "waiver_deadline_exceeded",
          },
        });
        if (revokeEventError) {
          console.warn("[send-waiver-reminder] waiver_events insert failed:", revokeEventError);
        }

        // Send cancellation email
        if (personEmail && sender) {
          await sendRenderedEmail({
            to: personEmail,
            history: { client: service, tenantId: eng.tenant_id, variables: { engagement_id: eng.id } },
            from: sender.from,
            replyTo: sender.replyTo,
            renderInput: {
              templateName: EMAIL_TEMPLATE_NAMES.WAIVER_CANCELLED,
              language,
              vertical: eng.tenants?.skin ?? null,
              healthDeclarations: eng.tenants?.health_declaration ?? null,
              schoolName,
              tenantColors: {
                primary_color: eng.tenants?.primary_color,
                accent_color: eng.tenants?.accent_color,
              },
              variables: {
                recipientName,
                className,
                refundNote,
              },
            },
          }).catch((e) =>
            console.error("[send-waiver-reminder] cancel email failed:", e, { engagementId: eng.id })
          );
        }

        results.cancelled.push(eng.id);
        continue;
      }

      // Only active pupils get the form reminders (owner rule, 22 Dec 2026). The deadline
      // above still applies to everyone: a paid place is kept, an unpaid one ends.
      if (!personGetsReminders(eng.people?.status)) {
        results.skipped_inactive.push(eng.id);
        continue;
      }

      const MS_48H = 48 * 60 * 60 * 1000;
      const MS_5D  =  5 * 24 * 60 * 60 * 1000;

      // 2. 48-hour reminder (final notice, not yet sent)
      if (msUntilDeadline <= MS_48H && !eng.waiver_48h_reminded_at) {
        if (personEmail && sender) {
          try {
            const expireAt = Math.floor(deadline.getTime() / 1000);
            const wt = await signWaiverToken(service, {
              eid: eng.id,
              tid: eng.tenant_id,
              em: personEmail,
              exp: expireAt,
            });
            const signUrl = `${tenantBaseUrl(eng.tenants)}/enrol/complete?engagementId=${encodeURIComponent(eng.id)}&wt=${wt}`;

            await sendRenderedEmail({
              to: personEmail,
              history: { client: service, tenantId: eng.tenant_id, variables: { engagement_id: eng.id } },
              from: sender.from,
              replyTo: sender.replyTo,
              renderInput: {
                templateName: EMAIL_TEMPLATE_NAMES.WAIVER_REMINDER,
                language,
                vertical: eng.tenants?.skin ?? null,
                healthDeclarations: eng.tenants?.health_declaration ?? null,
                schoolName,
                tenantColors: {
                  primary_color: eng.tenants?.primary_color,
                  accent_color: eng.tenants?.accent_color,
                },
                variables: {
                  recipientName,
                  className,
                  signUrl,
                  deadlineDate: eng.waiver_deadline,
                  isUrgent: true,
                  // The studio's own words (Edit words, owner 23 Dec 2026); the class, the deadline,
                  // the button and the "Already signed?" line stay locked.
                  ...ownWordsVariables(eng.tenants?.email_texts, "form_reminder", language),
                },
              },
            });
          } catch (emailErr) {
            console.error("[send-waiver-reminder] 48h email failed:", emailErr, { engagementId: eng.id });
            results.errors.push(`${eng.id}: 48h email failed`);
          }
        }

        await service
          .from("engagements")
          .update({ waiver_48h_reminded_at: now.toISOString() })
          .eq("id", eng.id);

        results.reminded_48h.push(eng.id);
        continue;
      }

      // 3. 5-day reminder (first notice, not yet sent)
      if (msUntilDeadline <= MS_5D && !eng.waiver_5d_reminded_at) {
        if (personEmail && sender) {
          try {
            const expireAt = Math.floor(deadline.getTime() / 1000);
            const wt = await signWaiverToken(service, {
              eid: eng.id,
              tid: eng.tenant_id,
              em: personEmail,
              exp: expireAt,
            });
            const signUrl = `${tenantBaseUrl(eng.tenants)}/enrol/complete?engagementId=${encodeURIComponent(eng.id)}&wt=${wt}`;

            await sendRenderedEmail({
              to: personEmail,
              history: { client: service, tenantId: eng.tenant_id, variables: { engagement_id: eng.id } },
              from: sender.from,
              replyTo: sender.replyTo,
              renderInput: {
                templateName: EMAIL_TEMPLATE_NAMES.WAIVER_REMINDER,
                language,
                vertical: eng.tenants?.skin ?? null,
                healthDeclarations: eng.tenants?.health_declaration ?? null,
                schoolName,
                tenantColors: {
                  primary_color: eng.tenants?.primary_color,
                  accent_color: eng.tenants?.accent_color,
                },
                variables: {
                  recipientName,
                  className,
                  signUrl,
                  deadlineDate: eng.waiver_deadline,
                  isUrgent: false,
                  // The studio's own words (Edit words, owner 23 Dec 2026); the class, the deadline,
                  // the button and the "Already signed?" line stay locked.
                  ...ownWordsVariables(eng.tenants?.email_texts, "form_reminder", language),
                },
              },
            });
          } catch (emailErr) {
            console.error("[send-waiver-reminder] 5d email failed:", emailErr, { engagementId: eng.id });
            results.errors.push(`${eng.id}: 5d email failed`);
          }
        }

        await service
          .from("engagements")
          .update({ waiver_5d_reminded_at: now.toISOString() })
          .eq("id", eng.id);

        results.reminded_5d.push(eng.id);
      }
    } catch (engErr) {
      console.error("[send-waiver-reminder] unexpected error for engagement:", engErr, { engagementId: eng.id });
      results.errors.push(`${eng.id}: unexpected error`);
    }
  }

  console.log("[send-waiver-reminder] done:", results);
  return jsonResponse({ ok: true, processed: rows.length, results });
}));

