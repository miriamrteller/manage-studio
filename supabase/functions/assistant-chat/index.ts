import { studioWordsOf } from "../_shared/email-dist/config/studio-words.js";
import { AI_MODEL } from "../_shared/ai-model.ts";
import Anthropic from "npm:@anthropic-ai/sdk@1.13.0";
import { corsHeaders, jsonResponse } from "../_shared/edge-runtime/cors.ts";
import { createServiceClient } from "../_shared/edge-runtime/supabase.ts";
import { withMonitoring } from "../_shared/monitoring.ts";
import {
  AUDIT_ACTION,
  type AssistantRequest,
  buildSystemPrompt,
  buildUserContent,
  DAILY_QUESTION_LIMIT,
  FILED_PREFIX,
  filedReason,
  MAX_REPLY_TOKENS,
  PLATFORM_DAILY_LIMIT,
  guideIdsFor,
  parseReply,
  lookupsOffered,
  personNumbersIn,
  replyJsonSchema,
  requestSchema,
  startOfUtcDay,
} from "../_shared/assistant.ts";
import { findPages, gatesFor } from "../_shared/app-pages.ts";

/**
 * assistant-chat — "Ask OpalSwift" for studio admins (phase 1, read-only).
 *
 * Answers a question from the help guides (_shared/help-guides.ts) and, where no
 * guide covers it, from the app map built from the app's code: the few pages (admin,
 * teachers' or clients') that match the question best, with their dialogs, forms and
 * wording (_shared/app-map.ts, _shared/app-pages.ts). It
 * reads no studio data and changes nothing: the reply can name a guide whose
 * guided tour the app runs, and values the app fills into a form, which the
 * admin then checks and submits themselves.
 *
 * Only a signed-in studio admin of a studio with the beta feature
 * 'platform:assistant.help' switched on can call it. The studio comes from the
 * caller's own profile. 20 questions per person per day. Answers are not stored;
 * one audit_log row per question holds token counts only. A real question the
 * guides don't cover is filed in studio_feedback (owner-only) as a guide gap.
 * Needs ANTHROPIC_API_KEY; without it the function answers 503.
 */

/** Haiku by default (owner, 24 Nov 2026): the answers come from a short set of guides. */
const MODEL = AI_MODEL;
const FEATURE = "platform:assistant.help";

Deno.serve(withMonitoring("assistant-chat", async (req) => {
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

  // Fails closed: when the features can't be read, no question goes to the model.
  const { data: features, error: featureError } = await service.rpc("get_tenant_features", { p_tenant_id: tenantId });
  if (featureError || !Array.isArray(features)) return jsonResponse({ error: "feature_check_unavailable" }, 503);
  if (!(features as string[]).includes(FEATURE)) return jsonResponse({ error: "feature_off" }, 403);

  let body: AssistantRequest;
  try {
    body = requestSchema.parse(await req.json());
  } catch {
    return jsonResponse({ error: "Invalid payload" }, 400);
  }

  const { data: tenant } = await service.from("tenants").select("skin, labels, assistant_studio_data, subdomain").eq("id", tenantId).single();
  const skin = (tenant?.skin as string | undefined) ?? "";
  const studioWords = studioWordsOf(tenant);
  // "Ask about your studio": on in the app and on for this studio (its admin's own switch).
  const studioData = body.studio_data === true && tenant?.assistant_studio_data === true;
  // The lookups that fit what this studio works with (the app sends them; unknown ones are dropped).
  const lookups = lookupsOffered(body.lookups);

  const { count } = await service
    .from("audit_log")
    .select("id", { count: "exact", head: true })
    .eq("tenant_id", tenantId)
    .eq("actor_id", profile.id)
    .eq("action", AUDIT_ACTION)
    .gte("created_at", startOfUtcDay(new Date()));
  if ((count ?? 0) >= DAILY_QUESTION_LIMIT) {
    return jsonResponse({ error: "daily_limit", limit: DAILY_QUESTION_LIMIT }, 429);
  }

  // Spending cap for the whole platform (owner, 24 Nov 2026: keep the AI bill tiny until
  // paying studios use it). Fails closed: if the count can't be read, no question is sent.
  const { count: platformCount, error: platformError } = await service
    .from("audit_log")
    .select("id", { count: "exact", head: true })
    .eq("action", AUDIT_ACTION)
    .gte("created_at", startOfUtcDay(new Date()));
  if (platformError || (platformCount ?? 0) >= PLATFORM_DAILY_LIMIT) {
    return jsonResponse({ error: "platform_limit" }, 429);
  }

  const apiKey = Deno.env.get("ANTHROPIC_API_KEY")?.trim();
  if (!apiKey) return jsonResponse({ error: "not_configured" }, 503);

  const language = body.language;
  const guideIds = guideIdsFor(language, skin);
  const history = (body.history ?? []).map((turn) => ({ role: turn.role, content: turn.text }));
  // History must start with the person and alternate; drop anything that doesn't.
  while (history.length && history[0].role !== "user") history.shift();
  // App map: the few pages whose name or wording match the question (with the last question,
  // for follow-ups such as "and where is that?"). The app's own wording only.
  const lastQuestion = [...(body.history ?? [])].reverse().find((turn) => turn.role === "user")?.text ?? "";
  // New features reach a studio on monthly updates on the 1st: Ask OpalSwift waits for them too.
  const { data: earlyOn } = await service.rpc("tenant_early_features", { p_tenant_id: tenantId });
  const open = gatesFor(features as string[], { switchOn: earlyOn === true, subdomain: tenant?.subdomain as string | undefined });
  const pages = findPages(`${body.question} ${lastQuestion}`, language, skin, body.menu, body.route, open, studioWords);

  // The "[person N]" the app put in for names it recognised, in the question and the chat.
  const personNumbers = studioData
    ? personNumbersIn([body.question, ...(body.history ?? []).map((turn) => turn.text)].join("\n"))
    : null;

  const client = new Anthropic({ apiKey });
  let message: Anthropic.Message;
  try {
    message = await client.messages.create({
      model: MODEL,
      // Answers are about 120 words; this caps the cost of a runaway reply.
      max_tokens: MAX_REPLY_TOKENS,
      system: [{ type: "text", text: buildSystemPrompt(language, skin, studioData, lookups, studioWords), cache_control: { type: "ephemeral" } }],
      messages: [...history, { role: "user", content: buildUserContent(body.question, body.route, pages) }],
      output_config: {
        effort: "low",
        format: { type: "json_schema", schema: replyJsonSchema(guideIds, studioData, lookups) },
      },
    });
  } catch (err) {
    console.error("assistant-chat: model call failed", err instanceof Error ? err.message : err);
    return jsonResponse({ error: "model_unavailable" }, 502);
  }

  const text = message.content.find((block): block is Anthropic.TextBlock => block.type === "text")?.text ?? "";
  // Only an admin page can be opened with "Show me"; teachers' and clients' pages are explained.
  const openable = pages.filter((p) => p.kind === "admin").map((p) => p.path);
  const reply = message.stop_reason === "refusal" ? null : parseReply(text, guideIds, skin, openable, personNumbers, lookups);

  // Counts toward the limit even when the reply was unusable: the tokens were spent.
  await service.from("audit_log").insert({
    tenant_id: tenantId,
    actor_id: profile.id,
    action: AUDIT_ACTION,
    entity_type: "assistant",
    after_state: {
      model: MODEL,
      language,
      input_tokens: message.usage.input_tokens,
      cache_read_input_tokens: message.usage.cache_read_input_tokens ?? 0,
      output_tokens: message.usage.output_tokens,
      unknown: reply?.unknown ?? true,
      guide_ids: reply?.guideIds ?? [],
      pages: pages.map((p) => p.path),
      open_page: reply?.openPage ?? null,
      stop_reason: message.stop_reason,
      // Which lookup ran, never who it was about.
      lookup: reply?.lookup?.kind ?? null,
    },
  });

  // A real question with no answer goes to the owner's Feedback inbox (Help), so it gets
  // answered and a guide written (owner, 24 Nov 2026): one the guides don't cover, and one
  // whose reply was cut off or unreadable, which was once lost (16 Dec 2026). Off-topic or
  // abusive questions are not filed.
  const filed = filedReason(reply, message.stop_reason);
  let passedOn = false;
  if (filed) {
    const { error: fileError } = await service.from("studio_feedback").insert({
      tenant_id: tenantId,
      sent_by: profile.id,
      kind: "help",
      message: `${FILED_PREFIX[filed]}${body.question}`,
      route: body.route ?? null,
    });
    if (fileError) console.error("assistant-chat: filing the question failed", fileError.message);
    passedOn = !fileError;
  }
  if (!reply) {
    // Once the question is filed the app says so politely, not as an error.
    return passedOn ? jsonResponse({ error: "passed_on" }) : jsonResponse({ error: "no_answer" }, 502);
  }
  return jsonResponse({ ok: true, reply, remaining: Math.max(0, DAILY_QUESTION_LIMIT - (count ?? 0) - 1) });
}));
