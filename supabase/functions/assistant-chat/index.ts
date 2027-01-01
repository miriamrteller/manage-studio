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
import { type FoundPage, findPages, type GateOpen, gatesFor } from "../_shared/app-pages.ts";
import {
  buildCodePrompt,
  buildCodeUserContent,
  CODE_AUDIT_ACTION,
  CODE_USAGE_ACTION,
  codeReplyJsonSchema,
  type CodePiece,
  findCodePieces,
  type LatestAsk,
  MAX_CODE_REPLY_TOKENS,
  mayLookFurther,
  openablePages,
  parseCodeReply,
  unpackCodeIndex,
} from "../_shared/assistant-code.ts";
import { CODE_INDEX_GZ_BASE64 } from "../_shared/code-index.ts";
import { LOOK_FURTHER_RELEASE } from "../_shared/email-dist/assistantReply.js";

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
 * Only a signed-in studio admin of a studio with the feature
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

  if (body.look_further) {
    return await lookFurther({ service, tenantId, actorId: profile.id, body, askedId: body.look_further, skin, features: features as string[], tenant, studioWords });
  }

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
  const { data: logged, error: logError } = await service.from("audit_log").insert({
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
  }).select("id").single();
  if (logError) console.error("assistant-chat: question row not saved", logError.message);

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
  // Not in the guides: the app may look further, in how OpalSwift works (owner yes, 31 Dec 2026).
  // Only once this studio has the release, and only for this question (its saved row).
  if (reply.unknownReason === "missing_guide" && CODE_INDEX_GZ_BASE64 && logged?.id && open(`release:${LOOK_FURTHER_RELEASE}`)) {
    reply.lookFurtherId = logged.id as string;
  }
  return jsonResponse({ ok: true, reply, remaining: Math.max(0, DAILY_QUESTION_LIMIT - (count ?? 0) - 1) });
}));

/** The code index, unpacked once per worker (it is built at each release). */
let codeIndex: Promise<CodePiece[]> | null = null;

type Service = ReturnType<typeof createServiceClient>;

/**
 * The second step: the guides and the pages didn't answer, so look in how OpalSwift works.
 * Only straight after this person's own unanswered question, once, so it counts once toward
 * the daily limits. Only the app's own code goes to the AI, with the question.
 */
async function lookFurther({ service, tenantId, actorId, body, askedId, skin, features, tenant, studioWords }: {
  service: Service;
  tenantId: string;
  actorId: string;
  body: AssistantRequest;
  /** The unanswered question's row, from its reply. */
  askedId: string;
  skin: string;
  features: string[];
  tenant: { subdomain?: unknown } | null;
  studioWords: ReturnType<typeof studioWordsOf>;
}): Promise<Response> {
  if (!CODE_INDEX_GZ_BASE64) return jsonResponse({ error: "look_further_unavailable" }, 409);
  // A failed read means "not early": only what every studio has can then be shown.
  const { data: earlyOn } = await service.rpc("tenant_early_features", { p_tenant_id: tenantId }); // ok(ignored-error): fails towards showing less
  const open: GateOpen = gatesFor(features, { switchOn: earlyOn === true, subdomain: tenant?.subdomain as string | undefined });
  // The server keeps the release date too: a studio can't ask for it before it has it.
  if (!open(`release:${LOOK_FURTHER_RELEASE}`)) return jsonResponse({ error: "look_further_refused" }, 409);
  const { data: latest, error: latestError } = await service
    .from("audit_log")
    .select("id, action, created_at, after_state")
    .eq("tenant_id", tenantId)
    .eq("actor_id", actorId)
    .in("action", [AUDIT_ACTION, CODE_AUDIT_ACTION])
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (latestError) return jsonResponse({ error: "feature_check_unavailable" }, 503);
  if (!mayLookFurther(latest as unknown as LatestAsk, AUDIT_ACTION, askedId)) return jsonResponse({ error: "look_further_refused" }, 409);

  const apiKey = Deno.env.get("ANTHROPIC_API_KEY")?.trim();
  if (!apiKey) return jsonResponse({ error: "not_configured" }, 503);

  const language = body.language;
  const found: FoundPage[] = findPages(body.question, language, skin, body.menu, body.route, open, studioWords);
  let pieces: CodePiece[];
  try {
    codeIndex ??= unpackCodeIndex(CODE_INDEX_GZ_BASE64);
    pieces = findCodePieces(body.question, await codeIndex, found, open);
  } catch (err) {
    codeIndex = null;
    console.error("assistant-chat: code index unreadable", err instanceof Error ? err.message : err);
    return jsonResponse({ error: "look_further_unavailable" }, 503);
  }

  // Saved before the AI is asked, and the step stops if it can't be: this row is what makes the
  // question look further only once (audit_log rows can't be changed, so the token counts go
  // in a second row afterwards).
  const { error: claimError } = await service.from("audit_log").insert({
    tenant_id: tenantId,
    actor_id: actorId,
    action: CODE_AUDIT_ACTION,
    entity_type: "assistant",
    after_state: { model: MODEL, language, pieces: pieces.length, asked: askedId },
  });
  if (claimError) {
    console.error("assistant-chat: code look row not saved", claimError.message);
    return jsonResponse({ error: "look_further_unavailable" }, 503);
  }
  if (pieces.length === 0) return jsonResponse({ ok: true, reply: null });
  const logUsage = async (after: Record<string, unknown>) => {
    const { error } = await service.from("audit_log").insert({
      tenant_id: tenantId,
      actor_id: actorId,
      action: CODE_USAGE_ACTION,
      entity_type: "assistant",
      after_state: { model: MODEL, language, asked: askedId, ...after },
    });
    if (error) console.error("assistant-chat: code look usage not saved", error.message);
  };

  const client = new Anthropic({ apiKey, timeout: 20_000, maxRetries: 0 });
  let message: Anthropic.Message;
  try {
    message = await client.messages.create({
      model: MODEL,
      max_tokens: MAX_CODE_REPLY_TOKENS,
      system: [{ type: "text", text: buildCodePrompt(language), cache_control: { type: "ephemeral" } }],
      messages: [{ role: "user", content: buildCodeUserContent(body.question, pieces) }],
      output_config: { effort: "low", format: { type: "json_schema", schema: codeReplyJsonSchema(openablePages(pieces)) } },
    });
  } catch (err) {
    // Out of time (20 s) or unavailable: the first answer stands (the question is already
    // filed). Not tried again: the person can ask again, which counts as a new question.
    console.error("assistant-chat: code look failed", err instanceof Error ? err.message : err);
    await logUsage({ found: false, failed: true });
    return jsonResponse({ error: "model_unavailable" }, 502);
  }
  const text = message.content.find((block): block is Anthropic.TextBlock => block.type === "text")?.text ?? "";
  const reply = message.stop_reason === "refusal" ? null : parseCodeReply(text, openablePages(pieces));
  await logUsage({
    input_tokens: message.usage.input_tokens,
    cache_read_input_tokens: message.usage.cache_read_input_tokens ?? 0,
    output_tokens: message.usage.output_tokens,
    found: reply !== null,
    open_page: reply?.openPage ?? null,
    stop_reason: message.stop_reason,
  });
  return jsonResponse({ ok: true, reply });
}
