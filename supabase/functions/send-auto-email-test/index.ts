/**
 * "Send a test to me" in the Add / Edit automatic email window (owner, 22 Dec 2026). Builds the
 * studio's own automatic email exactly as clients will get it (packages/shared/src/autoEmails.ts)
 * and sends it to the signed-in admin's own email address, never to anyone else. Nothing is
 * saved except one audit_log row per test; at most 20 tests per studio a day.
 *
 * Also "Send a test email to me" on every other email the studio can edit (owner, 29 Dec 2026:
 * "every email should have a test button"): with `email_key`, the words as typed in one language
 * (emailTextTestEmail in packages/shared/src/leadShare.ts). Same rules: only to the admin, the
 * same daily limit, nothing made. Receipt emails have their own test in Receipt settings.
 *
 * And "Send me a test" in Platform > Emails to studios: with `studio_tip`, one of OpalSwift's how-to
 * emails, for the platform owner only and only to the owner's own address. With `saved_email`, one of
 * OpalSwift's saved emails from the same page, in the same way.
 */
import { z } from "npm:zod@4.6.7";
import { corsHeaders, jsonResponse } from "../_shared/edge-runtime/cors.ts";
import { createServiceClient } from "../_shared/edge-runtime/supabase.ts";
import { withMonitoring } from "../_shared/monitoring.ts";
import { sendHtmlEmail } from "../_shared/email-client.ts";
import { resolveTenantSender, TENANT_SENDER_COLUMNS, type TenantSenderInput } from "../_shared/notification-from.ts";
import { tenantBaseUrl, TENANT_URL_COLUMNS } from "../_shared/tenant-url.ts";
import { loadMarketingFooterContext } from "../_shared/marketing.ts";
import {
  AUTO_EMAIL_KINDS,
  autoEmailWordsReady,
  buildAutoEmail,
  parseAutoEmailGift,
  parseAutoEmailWords,
} from "../_shared/email-dist/autoEmails.js";
import { EMAIL_TEXT_KEYS, type EmailTextSet } from "../_shared/email-dist/emailTexts.js";
import { emailTextTestEmail } from "../_shared/email-dist/leadShare.js";
import { STUDIO_TIPS } from "../_shared/email-dist/studioTips.js";
import { EXAMPLE_STEPS_LEFT } from "../_shared/email-dist/studioTipEmail.js";
import { sendStudioTip } from "../_shared/studio-tips.ts";
import { sendSavedEmailTest } from "../_shared/saved-email-send.ts";
import { SUPPORTED_LANGUAGES, type Language } from "../_shared/email-dist/i18n/languages.js";
import { studioWordsOf } from "../_shared/email-dist/config/studio-words.js";
import { addStudioDays, studioDate } from "../_shared/email-dist/studioTime.js";

const AUDIT_ACTION = "auto_email_test";
const STUDIO_DAILY_LIMIT = 20;

const autoEmailSchema = z.object({
  words: z.record(z.string(), z.unknown()),
  kind: z.enum(AUTO_EMAIL_KINDS),
  offering_id: z.string().uuid().nullable().optional(),
  gift: z.unknown().optional(),
  event: z.string().optional(),
});

const textWords = z.record(z.string(), z.string().max(4000));
const emailTextSchema = z.object({
  email_key: z.enum(EMAIL_TEXT_KEYS),
  lang: z.string().refine((v): v is Language => (SUPPORTED_LANGUAGES as readonly string[]).includes(v)),
  words: z.object({ message: textWords.optional(), signoff: textWords.optional() }),
});

const studioTipSchema = z.object({
  studio_tip: z.enum(STUDIO_TIPS),
  lang: z.enum(SUPPORTED_LANGUAGES),
});

const savedEmailSchema = z.object({
  saved_email: z.string().uuid(),
  lang: z.enum(SUPPORTED_LANGUAGES),
});

const requestSchema = z.union([studioTipSchema, savedEmailSchema, emailTextSchema, autoEmailSchema]);

function startOfUtcDay(now: Date): string {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())).toISOString();
}

Deno.serve(withMonitoring("send-auto-email-test", async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  if (req.method !== "POST") return jsonResponse({ error: "Method not allowed" }, 405);

  const token = (req.headers.get("authorization") ?? "").replace("Bearer ", "");
  if (!token) return jsonResponse({ error: "Missing authorization" }, 401);
  const service = createServiceClient();
  const { data: { user }, error: authError } = await service.auth.getUser(token);
  if (authError || !user?.email) return jsonResponse({ error: "Unauthorized" }, 401);

  const { data: profile } = await service.from("user_profiles").select("id, tenant_id, role").eq("id", user.id).single();
  const roles = (profile?.role as string[] | null) ?? [];
  if (!profile?.tenant_id || (!roles.includes("tenant_admin") && !roles.includes("super_admin"))) {
    return jsonResponse({ error: "Forbidden" }, 403);
  }
  const tenantId = profile.tenant_id as string;

  let body: z.infer<typeof requestSchema>;
  try {
    body = requestSchema.parse(await req.json());
  } catch {
    return jsonResponse({ error: "Invalid payload" }, 400);
  }
  const tip = "studio_tip" in body ? body : null;
  const saved = "saved_email" in body ? body : null;
  if ((tip || saved) && !roles.includes("super_admin")) return jsonResponse({ error: "Forbidden" }, 403);
  const textTest = "email_key" in body ? body : null;
  const own = "email_key" in body || "studio_tip" in body || "saved_email" in body ? null : body;
  const words = own ? parseAutoEmailWords(own.words) : null;
  if (own && !autoEmailWordsReady(words!)) return jsonResponse({ error: "empty" }, 400);
  const gift = own?.kind === "marketing" ? parseAutoEmailGift(own.gift) : null;

  const { count, error: countError } = await service
    .from("audit_log")
    .select("id", { count: "exact", head: true })
    .eq("tenant_id", tenantId)
    .eq("action", AUDIT_ACTION)
    .gte("created_at", startOfUtcDay(new Date()));
  if (countError || (count ?? 0) >= STUDIO_DAILY_LIMIT) return jsonResponse({ error: "daily_limit" }, 429);

  const { data: tenant, error: tenantError } = await service
    .from("tenants")
    .select(`id, name, primary_color, skin, labels, currency, ${TENANT_URL_COLUMNS}, ${TENANT_SENDER_COLUMNS}`)
    .eq("id", tenantId)
    .single();
  if (tenantError || !tenant) return jsonResponse({ error: "Not found" }, 404);
  const studio = (tenant as { name: string }).name;
  const name = typeof user.user_metadata?.full_name === "string" ? (user.user_metadata.full_name as string) : null;
  const colour = (tenant as { primary_color: string | null }).primary_color;
  const logTest = (entity_type: string, after_state: Record<string, string>) =>
    service.from("audit_log").insert({ tenant_id: tenantId, actor_id: profile.id, action: AUDIT_ACTION, entity_type, after_state });

  if (tip) {
    try {
      await sendStudioTip(service, {
        tip: tip.studio_tip,
        to: user.email,
        name,
        lang: tip.lang,
        stepsLeft: EXAMPLE_STEPS_LEFT,
        studio: { tenant_id: tenantId, ...(tenant as unknown as { subdomain: string | null; custom_domain: string | null }) },
      });
    } catch (err) {
      console.error("send-auto-email-test: studio tip not sent", err instanceof Error ? err.message : err);
      return jsonResponse({ error: "send_failed" }, 502);
    }
    await logTest("studio_tip", { tip: tip.studio_tip });
    return jsonResponse({ ok: true, to: user.email });
  }

  if (saved) {
    try {
      const found = await sendSavedEmailTest(service, { emailId: saved.saved_email, lang: saved.lang, to: user.email });
      if (!found) return jsonResponse({ error: "Not found" }, 404);
    } catch (err) {
      console.error("send-auto-email-test: saved email not sent", err instanceof Error ? err.message : err);
      return jsonResponse({ error: "send_failed" }, 502);
    }
    await logTest("saved_email", { saved_email: saved.saved_email });
    return jsonResponse({ ok: true, to: user.email });
  }

  let built: { subject: string; html: string; text: string };
  if (textTest) {
    built = emailTextTestEmail({
      key: textTest.email_key,
      lang: textTest.lang as Language,
      words: textTest.words as Partial<EmailTextSet>,
      studio,
      recipientName: name,
      colour,
      studioWords: studioWordsOf(tenant as { skin?: unknown; labels?: unknown }),
      exampleUrl: tenantBaseUrl(tenant as never),
    });
  } else {
    let className: string | null = null;
    if (own!.offering_id) {
      const { data: offering } = await service.from("offerings").select("name").eq("tenant_id", tenantId).eq("id", own!.offering_id)
        .maybeSingle();
      className = (offering as { name: string } | null)?.name ?? null;
    }
    let marketing: { details: string; unsubscribeUrl: string } | null = null;
    if (own!.kind === "marketing") {
      const ctx = await loadMarketingFooterContext(service, tenantId);
      // A test has no real unsubscribe link: the one clients get is personal.
      marketing = { details: [studio, ctx.address, ctx.phone].filter(Boolean).join(", "), unsubscribeUrl: `${tenantBaseUrl(tenant as never)}/unsubscribe` };
    }
    built = buildAutoEmail({
      studio,
      recipientName: name,
      words: words!,
      about: className ? { en: className, he: className } : null,
      colour,
      marketing,
      test: true,
      // A test shows a sample code: no real code is made for the studio's own address.
      gift: marketing && gift
        ? {
          gift,
          code: gift.type === "discount" ? "GIFT-SAMPLE" : null,
          lastDay: addStudioDays(studioDate(), gift.days),
          currency: (tenant as { currency?: string | null }).currency ?? null,
          url: tenantBaseUrl(tenant as never),
          birthday: own!.event === "birthday",
        }
        : null,
    });
  }
  const sender = resolveTenantSender(tenant as unknown as TenantSenderInput);
  try {
    await sendHtmlEmail({ to: user.email, from: sender.from, replyTo: sender.replyTo, subject: built.subject, html: built.html, text: built.text });
  } catch (err) {
    console.error("send-auto-email-test: send failed", err instanceof Error ? err.message : err);
    return jsonResponse({ error: "send_failed" }, 502);
  }
  if (textTest) await logTest("email_text", { email_key: textTest.email_key });
  else await logTest("auto_email", { kind: own!.kind });
  return jsonResponse({ ok: true, to: user.email });
}));
