import { AI_MODEL } from "../_shared/ai-model.ts";
import Anthropic from "npm:@anthropic-ai/sdk@1.13.0";
import { z } from "npm:zod@4.6.7";
import { corsHeaders, jsonResponse } from "../_shared/edge-runtime/cors.ts";
import { createServiceClient } from "../_shared/edge-runtime/supabase.ts";
import { withMonitoring } from "../_shared/monitoring.ts";
import {
  parseReceiptReading,
  RECEIPT_READ_MEDIA_TYPES,
  receiptReadingJsonSchema,
  receiptReadingSystemPrompt,
} from "../_shared/email-dist/receiptReading.js";
import { studioDate } from "../_shared/email-dist/studioTime.js";
import { SUPPORTED_LANGUAGES } from "../_shared/email-dist/i18n/languages.js";

/**
 * Reads a receipt photo or PDF for a new expense (owner, 23 Dec 2026). The app sends the picture
 * the studio just took or chose; this returns what it could read (date, supplier, tax number,
 * total, the VAT printed on it, a short description and one of the studio's own categories). The
 * app fills those into the expense form; the studio checks them and presses Save. Nothing is
 * saved here: the picture itself is kept by the app in the studio's private receipts folder.
 *
 * Only a signed-in studio admin can call it. One audit_log row per call with token counts, never
 * the picture or what it says. Limits keep the AI bill tiny: 60 per studio and 400 platform-wide
 * per day (UTC). Needs ANTHROPIC_API_KEY; without it the function answers 503 and the studio types
 * the expense in as before.
 */

const MODEL = AI_MODEL;
const AUDIT_ACTION = "expense_receipt_read";
const STUDIO_DAILY_LIMIT = 60;
const PLATFORM_DAILY_LIMIT = 400;
const MAX_REPLY_TOKENS = 1500;
/** The receipts folder takes up to 5 MB; base64 is a third bigger. */
const MAX_BASE64_CHARS = 7_000_000;

const requestSchema = z.object({
  file_base64: z.string().min(16).max(MAX_BASE64_CHARS).regex(/^[A-Za-z0-9+/=]+$/),
  media_type: z.enum(RECEIPT_READ_MEDIA_TYPES),
  language: z.enum(SUPPORTED_LANGUAGES),
});

function startOfUtcDay(now: Date): string {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())).toISOString();
}

Deno.serve(withMonitoring("read-expense-receipt", async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  if (req.method !== "POST") return jsonResponse({ error: "Method not allowed" }, 405);

  const token = (req.headers.get("authorization") ?? "").replace("Bearer ", "");
  if (!token) return jsonResponse({ error: "Missing authorization" }, 401);

  const service = createServiceClient();
  const { data: { user }, error: authError } = await service.auth.getUser(token);
  if (authError || !user) return jsonResponse({ error: "Unauthorized" }, 401);

  const { data: profile } = await service
    .from("user_profiles")
    .select("id, tenant_id, role")
    .eq("id", user.id)
    .single();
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

  const since = startOfUtcDay(new Date());
  // Fails closed: when a count can't be read, nothing goes to the model.
  const { count: studioCount, error: studioError } = await service
    .from("audit_log")
    .select("id", { count: "exact", head: true })
    .eq("tenant_id", tenantId)
    .eq("action", AUDIT_ACTION)
    .gte("created_at", since);
  if (studioError || (studioCount ?? 0) >= STUDIO_DAILY_LIMIT) return jsonResponse({ error: "daily_limit" }, 429);
  const { count: platformCount, error: platformError } = await service
    .from("audit_log")
    .select("id", { count: "exact", head: true })
    .eq("action", AUDIT_ACTION)
    .gte("created_at", since);
  if (platformError || (platformCount ?? 0) >= PLATFORM_DAILY_LIMIT) return jsonResponse({ error: "daily_limit" }, 429);

  const apiKey = Deno.env.get("ANTHROPIC_API_KEY")?.trim();
  if (!apiKey) return jsonResponse({ error: "not_configured" }, 503);

  // The studio's own switched-on categories, named in the language the studio uses the app in.
  const { data: categoryRows } = await service
    .from("expense_categories")
    .select("id, name, catalog:expense_category_catalog(name_en, name_he)")
    .eq("tenant_id", tenantId)
    .eq("is_active", true);
  const categories = (categoryRows ?? []).map((row) => {
    const catalog = (Array.isArray(row.catalog) ? row.catalog[0] : row.catalog) as
      | { name_en?: string | null; name_he?: string | null }
      | null;
    const catalogName = body.language === "he" ? catalog?.name_he : catalog?.name_en;
    return { id: row.id as string, name: (catalogName || row.name) as string };
  });
  const categoryIds = categories.map((c) => c.id);

  const file: Anthropic.ContentBlockParam = body.media_type === "application/pdf"
    ? { type: "document", source: { type: "base64", media_type: "application/pdf", data: body.file_base64 } }
    : {
      type: "image",
      source: {
        type: "base64",
        media_type: body.media_type as "image/jpeg" | "image/png" | "image/webp",
        data: body.file_base64,
      },
    };

  const client = new Anthropic({ apiKey });
  let message: Anthropic.Message;
  try {
    message = await client.messages.create({
      model: MODEL,
      max_tokens: MAX_REPLY_TOKENS,
      system: receiptReadingSystemPrompt(body.language, categories),
      messages: [{ role: "user", content: [file, { type: "text", text: "Read this receipt." }] }],
      output_config: {
        effort: "low",
        format: { type: "json_schema", schema: receiptReadingJsonSchema(categoryIds) },
      },
    });
  } catch (err) {
    console.error("read-expense-receipt: model call failed", err instanceof Error ? err.message : err);
    return jsonResponse({ error: "model_unavailable" }, 502);
  }

  const text = message.content.find((block): block is Anthropic.TextBlock => block.type === "text")?.text ?? "";
  let raw: unknown = null;
  if (message.stop_reason !== "refusal" && message.stop_reason !== "max_tokens") {
    try {
      raw = JSON.parse(text);
    } catch {
      raw = null;
    }
  }
  const reading = parseReceiptReading(raw, { categoryIds, today: studioDate(new Date()) });

  // Counts toward the limits even when nothing was read: the tokens were spent.
  await service.from("audit_log").insert({
    tenant_id: tenantId,
    actor_id: profile.id,
    action: AUDIT_ACTION,
    entity_type: "expense_receipt",
    after_state: {
      model: MODEL,
      media_type: body.media_type,
      input_tokens: message.usage.input_tokens,
      output_tokens: message.usage.output_tokens,
      stop_reason: message.stop_reason,
      read: reading !== null,
    },
  });

  if (!reading) return jsonResponse({ error: "not_read" }, 422);
  return jsonResponse({ reading });
}));
