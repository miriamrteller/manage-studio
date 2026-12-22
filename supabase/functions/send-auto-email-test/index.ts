/**
 * "Send a test to me" in the Add / Edit automatic email window (owner, 22 Dec 2026). Builds the
 * studio's own automatic email exactly as clients will get it (packages/shared/src/autoEmails.ts)
 * and sends it to the signed-in admin's own email address, never to anyone else. Nothing is
 * saved except one audit_log row per test; at most 20 tests per studio a day.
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
  parseAutoEmailWords,
} from "../_shared/email-dist/autoEmails.js";

const AUDIT_ACTION = "auto_email_test";
const STUDIO_DAILY_LIMIT = 20;

const requestSchema = z.object({
  words: z.record(z.string(), z.unknown()),
  kind: z.enum(AUTO_EMAIL_KINDS),
  offering_id: z.string().uuid().nullable().optional(),
});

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
  const words = parseAutoEmailWords(body.words);
  if (!autoEmailWordsReady(words)) return jsonResponse({ error: "empty" }, 400);

  const { count, error: countError } = await service
    .from("audit_log")
    .select("id", { count: "exact", head: true })
    .eq("tenant_id", tenantId)
    .eq("action", AUDIT_ACTION)
    .gte("created_at", startOfUtcDay(new Date()));
  if (countError || (count ?? 0) >= STUDIO_DAILY_LIMIT) return jsonResponse({ error: "daily_limit" }, 429);

  const { data: tenant, error: tenantError } = await service
    .from("tenants")
    .select(`id, name, primary_color, ${TENANT_URL_COLUMNS}, ${TENANT_SENDER_COLUMNS}`)
    .eq("id", tenantId)
    .single();
  if (tenantError || !tenant) return jsonResponse({ error: "Not found" }, 404);
  const studio = (tenant as { name: string }).name;

  let className: string | null = null;
  if (body.offering_id) {
    const { data: offering } = await service.from("offerings").select("name").eq("tenant_id", tenantId).eq("id", body.offering_id)
      .maybeSingle();
    className = (offering as { name: string } | null)?.name ?? null;
  }
  let marketing: { details: string; unsubscribeUrl: string } | null = null;
  if (body.kind === "marketing") {
    const ctx = await loadMarketingFooterContext(service, tenantId);
    // A test has no real unsubscribe link: the one clients get is personal.
    marketing = { details: [studio, ctx.address, ctx.phone].filter(Boolean).join(", "), unsubscribeUrl: `${tenantBaseUrl(tenant as never)}/unsubscribe` };
  }
  const name = typeof user.user_metadata?.full_name === "string" ? (user.user_metadata.full_name as string) : null;
  const built = buildAutoEmail({
    studio,
    recipientName: name,
    words,
    about: className ? { en: className, he: className } : null,
    colour: (tenant as { primary_color: string | null }).primary_color,
    marketing,
    test: true,
  });
  const sender = resolveTenantSender(tenant as unknown as TenantSenderInput);
  try {
    await sendHtmlEmail({ to: user.email, from: sender.from, replyTo: sender.replyTo, subject: built.subject, html: built.html, text: built.text });
  } catch (err) {
    console.error("send-auto-email-test: send failed", err instanceof Error ? err.message : err);
    return jsonResponse({ error: "send_failed" }, 502);
  }
  await service.from("audit_log").insert({
    tenant_id: tenantId,
    actor_id: profile.id,
    action: AUDIT_ACTION,
    entity_type: "auto_email",
    after_state: { kind: body.kind },
  });
  return jsonResponse({ ok: true, to: user.email });
}));
