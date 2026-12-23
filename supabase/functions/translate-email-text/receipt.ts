import { AI_MODEL } from "../_shared/ai-model.ts";
import Anthropic from "npm:@anthropic-ai/sdk@1.13.0";
import { z } from "npm:zod@4.6.7";
import { jsonResponse } from "../_shared/edge-runtime/cors.ts";
import {
  parseReceiptReading,
  RECEIPT_READ_MEDIA_TYPES,
  receiptReadingJsonSchema,
  receiptReadingSystemPrompt,
} from "../_shared/email-dist/receiptReading.js";
import { studioDate } from "../_shared/email-dist/studioTime.js";
import { SUPPORTED_LANGUAGES } from "../_shared/email-dist/i18n/languages.js";
import { dailyLimitReached, type DailyLimit, type ServiceClient, type StudioAdmin } from "./access.ts";

/**
 * Reads a receipt photo or PDF for a new expense (owner, 23 Dec 2026). The app sends the picture
 * the studio just took or chose; this returns what it could read (date, supplier, tax number,
 * total, the VAT printed on it, a short description and one of the studio's own categories). The
 * app fills those into the expense form; the studio checks them and presses Save. Nothing is
 * saved here: the picture itself is kept by the app in the studio's private receipts folder.
 *
 * One audit_log row per call with token counts, never the picture or what it says. Limits keep
 * the AI bill tiny: 60 per studio and 400 platform-wide per day (UTC). Without ANTHROPIC_API_KEY
 * it answers 503 and the studio types the expense in as before.
 */

const MODEL = AI_MODEL;
export const RECEIPT_LIMIT: DailyLimit = { action: "expense_receipt_read", perStudio: 60, platform: 400 };
const MAX_REPLY_TOKENS = 1500;
/** The receipts folder takes up to 5 MB; base64 is a third bigger. */
const MAX_BASE64_CHARS = 7_000_000;

const requestSchema = z.object({
  file_base64: z.string().min(16).max(MAX_BASE64_CHARS).regex(/^[A-Za-z0-9+/=]+$/),
  media_type: z.enum(RECEIPT_READ_MEDIA_TYPES),
  language: z.enum(SUPPORTED_LANGUAGES),
});

export async function readExpenseReceipt(
  service: ServiceClient,
  admin: StudioAdmin,
  input: unknown,
): Promise<Response> {
  let body: z.infer<typeof requestSchema>;
  try {
    body = requestSchema.parse(input);
  } catch {
    return jsonResponse({ error: "Invalid payload" }, 400);
  }

  if (await dailyLimitReached(service, admin.tenantId, RECEIPT_LIMIT)) {
    return jsonResponse({ error: "daily_limit" }, 429);
  }

  const apiKey = Deno.env.get("ANTHROPIC_API_KEY")?.trim();
  if (!apiKey) return jsonResponse({ error: "not_configured" }, 503);

  // The studio's own switched-on categories, named in the language the studio uses the app in.
  const { data: categoryRows } = await service
    .from("expense_categories")
    .select("id, name, catalog:expense_category_catalog(name_en, name_he)")
    .eq("tenant_id", admin.tenantId)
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
    console.error("translate-email-text (receipt): model call failed", err instanceof Error ? err.message : err);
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
    tenant_id: admin.tenantId,
    actor_id: admin.actorId,
    action: RECEIPT_LIMIT.action,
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
}
