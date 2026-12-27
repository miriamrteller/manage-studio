import { AI_MODEL } from "../_shared/ai-model.ts";
import Anthropic from "npm:@anthropic-ai/sdk@1.13.0";
import { z } from "npm:zod@4.6.7";
import { jsonResponse } from "../_shared/edge-runtime/cors.ts";
import {
  MESSAGE_READ_FORMS,
  MESSAGE_READ_MAX_CHARS,
  MESSAGE_READ_MAX_CHOICES,
  PASTE_MESSAGE_ON_LIVE,
  messageReadingJsonSchema,
  messageReadingSystemPrompt,
  parseMessageReading,
} from "../_shared/email-dist/messageReading.js";
import { studioDate } from "../_shared/email-dist/studioTime.js";
import { isLiveSupabaseUrl } from "../_shared/email-dist/supabaseProjects.js";
import { SUPPORTED_LANGUAGES } from "../_shared/email-dist/i18n/languages.js";
import { dailyLimitReached, type DailyLimit, type ServiceClient, type StudioAdmin } from "./access.ts";

/**
 * Paste a message (owner, 23 Dec 2026). The app sends the text the studio pasted and, for a new
 * project, the names of the studio's packages; this returns what it could read. The app fills
 * those into the open window; the studio checks them and presses Save. Nothing is saved or sent.
 *
 * One audit_log row per call with token counts, never the message or what was read. Limits keep
 * the AI bill tiny: 60 per studio and 400 platform-wide per day (UTC). Without ANTHROPIC_API_KEY
 * it answers 503 and the studio types the details in as before.
 */

const MODEL = AI_MODEL;
export const MESSAGE_LIMIT: DailyLimit = { action: "message_read", perStudio: 60, platform: 400 };
const MAX_REPLY_TOKENS = 600;

const requestSchema = z.object({
  text: z.string().trim().min(3).max(MESSAGE_READ_MAX_CHARS),
  form: z.enum(MESSAGE_READ_FORMS),
  language: z.enum(SUPPORTED_LANGUAGES),
  choices: z
    .array(z.object({ id: z.string().uuid(), name: z.string().trim().min(1).max(120) }))
    .max(MESSAGE_READ_MAX_CHOICES)
    .optional(),
});

export async function readPastedMessage(
  service: ServiceClient,
  admin: StudioAdmin,
  input: unknown,
): Promise<Response> {
  // Dev only until it has been tried there: no real client message goes to the AI on live.
  if (!PASTE_MESSAGE_ON_LIVE && isLiveSupabaseUrl(Deno.env.get("SUPABASE_URL"))) {
    return jsonResponse({ error: "not_available" }, 403);
  }

  let body: z.infer<typeof requestSchema>;
  try {
    body = requestSchema.parse(input);
  } catch {
    return jsonResponse({ error: "Invalid payload" }, 400);
  }

  if (await dailyLimitReached(service, admin.tenantId, MESSAGE_LIMIT)) {
    return jsonResponse({ error: "daily_limit" }, 429);
  }

  const apiKey = Deno.env.get("ANTHROPIC_API_KEY")?.trim();
  if (!apiKey) return jsonResponse({ error: "not_configured" }, 503);

  const choices = body.form === "project" ? body.choices ?? [] : [];
  const choiceIds = choices.map((c) => c.id);
  const today = studioDate(new Date());

  const client = new Anthropic({ apiKey });
  let message: Anthropic.Message;
  try {
    message = await client.messages.create({
      model: MODEL,
      max_tokens: MAX_REPLY_TOKENS,
      system: messageReadingSystemPrompt(body.form, body.language, today, choices),
      messages: [{ role: "user", content: body.text }],
      output_config: {
        effort: "low",
        format: { type: "json_schema", schema: messageReadingJsonSchema(choiceIds) },
      },
    });
  } catch (err) {
    console.error("translate-email-text (message): model call failed", err instanceof Error ? err.message : err);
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
  const reading = parseMessageReading(raw, { form: body.form, choiceIds, today });

  // Counts toward the limits even when nothing was read: the tokens were spent.
  await service.from("audit_log").insert({
    tenant_id: admin.tenantId,
    actor_id: admin.actorId,
    action: MESSAGE_LIMIT.action,
    entity_type: "pasted_message",
    after_state: {
      model: MODEL,
      form: body.form,
      input_tokens: message.usage.input_tokens,
      output_tokens: message.usage.output_tokens,
      stop_reason: message.stop_reason,
      read: reading !== null,
    },
  });

  if (!reading) return jsonResponse({ error: "not_read" }, 422);
  return jsonResponse({ reading });
}
