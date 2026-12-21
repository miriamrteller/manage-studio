import { AI_MODEL } from "../_shared/ai-model.ts";
import Anthropic from "npm:@anthropic-ai/sdk@1.13.0";
import { z } from "npm:zod@4.6.7";
import { corsHeaders, jsonResponse } from "../_shared/edge-runtime/cors.ts";
import { createServiceClient } from "../_shared/edge-runtime/supabase.ts";
import { withMonitoring } from "../_shared/monitoring.ts";
import { cleanEmailText, EMAIL_MESSAGE_MAX } from "../_shared/email-dist/emailTexts.js";
import type { Language } from "../_shared/email-dist/i18n/languages.js";

/**
 * Writes the other language of a studio's own email words (owner, 17 Dec 2026: "edit only the
 * English or the Hebrew and the other is generated"). The studio types its message or sign-off in
 * the language it uses the app in; this returns the same words in the other language, to save
 * next to them. The studio can still change the result.
 *
 * Only a signed-in studio admin can call it. Nothing is stored here except one audit_log row
 * per call with token counts. Limits keep the AI bill tiny: 60 per studio and 400 platform-wide
 * per day (UTC). Needs ANTHROPIC_API_KEY; without it the function answers 503 and the app asks the
 * studio to write the other language itself.
 */

/** Same model as Ask OpalSwift (owner, 24 Nov 2026: Haiku by default). */
const MODEL = AI_MODEL;
const AUDIT_ACTION = "email_text_translate";
const STUDIO_DAILY_LIMIT = 60;
const PLATFORM_DAILY_LIMIT = 400;
const MAX_REPLY_TOKENS = 1200;

const requestSchema = z.object({
  text: z.string().min(1).max(EMAIL_MESSAGE_MAX + 200),
  from: z.enum(["en", "he"]),
});

function startOfUtcDay(now: Date): string {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())).toISOString();
}

export function systemPrompt(from: Language): string {
  const to = from === "en" ? "Hebrew" : "British English";
  return [
    `You translate short emails that a small studio (dance, art, photography and similar) sends to its clients, from ${
      from === "en" ? "English" : "Hebrew"
    } into ${to}.`,
    "The text is only the studio's own message: the greeting, names, classes, prices, dates, buttons and links are added around it automatically.",
    "Write it the way a native speaker would naturally say it, warm and plain, not word for word.",
    from === "en"
      ? "In Hebrew, address the reader in the plural (אתם), which suits parents and adults alike."
      : "Use British spelling and short sentences.",
    "Keep the same meaning, paragraphs and line breaks. Keep names of people, classes and the studio as they are.",
    "Do not add a greeting, a sign-off, links or anything that is not in the text. Do not explain.",
    "Reply with the translation only.",
  ].join("\n");
}

Deno.serve(withMonitoring("translate-email-text", async (req) => {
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
  const text = cleanEmailText(body.text);
  if (!text) return jsonResponse({ error: "Invalid payload" }, 400);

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

  const client = new Anthropic({ apiKey });
  let message: Anthropic.Message;
  try {
    message = await client.messages.create({
      model: MODEL,
      max_tokens: MAX_REPLY_TOKENS,
      system: systemPrompt(body.from),
      messages: [{ role: "user", content: text }],
    });
  } catch (err) {
    console.error("translate-email-text: model call failed", err instanceof Error ? err.message : err);
    return jsonResponse({ error: "model_unavailable" }, 502);
  }

  const raw = message.content.find((block): block is Anthropic.TextBlock => block.type === "text")?.text ?? "";
  const translated = message.stop_reason === "refusal" || message.stop_reason === "max_tokens" ? "" : cleanEmailText(raw);

  // Counts toward the limits even when the reply was unusable: the tokens were spent.
  await service.from("audit_log").insert({
    tenant_id: tenantId,
    actor_id: profile.id,
    action: AUDIT_ACTION,
    entity_type: "email_text",
    after_state: {
      model: MODEL,
      from: body.from,
      input_tokens: message.usage.input_tokens,
      output_tokens: message.usage.output_tokens,
      stop_reason: message.stop_reason,
    },
  });

  if (!translated) return jsonResponse({ error: "model_unavailable" }, 502);
  return jsonResponse({ text: translated });
}));
