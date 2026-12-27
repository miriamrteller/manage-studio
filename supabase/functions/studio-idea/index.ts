import { z } from "npm:zod@4.6.7";
import { handleOptions, jsonResponse } from "../_shared/edge-runtime/cors.ts";
import { createServiceClient, requireAuthUser } from "../_shared/edge-runtime/supabase.ts";
import { withMonitoring } from "../_shared/monitoring.ts";
import { IDEA_COLUMNS, type IdeaRow, ownerDecide, studioAccept, studioSuggest } from "../_shared/ideas/flow.ts";
import { sendHelpAnswer } from "../_shared/help-answers/answers.ts";
import { MAX_CHANGE_CHARS, MAX_CHANGE_ROUNDS, MAX_OWNER_NOTE_CHARS } from "../_shared/email-dist/ideas.js";

/**
 * studio-idea — one studio idea (owner, 21 Dec 2026; see _shared/ideas/flow.ts).
 *
 * Studio admin of the idea's studio:
 *   { action: "get", id }               the plan and where it stands (the studio lines only)
 *   { action: "accept", id }            "Yes, that's it": final, goes to the owner
 *   { action: "suggest", id, text }     "Suggest changes" (at most 2 rounds)
 * Platform owner (super_admin):
 *   { action: "decide", id, decision: "build" | "not_doing", note? }
 *   { action: "send_help_answer", id }  sends a help question's stored answer to the studio;
 *                                       refused ("sending_off") until the owner says yes
 *
 * The studio comes from the caller's own profile, never from the request. A studio never sees
 * the owner's check (who else it helps, the recommendation).
 */
const bodySchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("get"), id: z.string().uuid() }),
  z.object({ action: z.literal("accept"), id: z.string().uuid() }),
  z.object({ action: z.literal("suggest"), id: z.string().uuid(), text: z.string().trim().min(1).max(MAX_CHANGE_CHARS) }),
  z.object({
    action: z.literal("decide"),
    id: z.string().uuid(),
    decision: z.enum(["build", "not_doing"]),
    note: z.string().max(MAX_OWNER_NOTE_CHARS).optional(),
  }),
  z.object({ action: z.literal("send_help_answer"), id: z.string().uuid() }),
]);

Deno.serve(withMonitoring("studio-idea", async (req) => {
  const options = handleOptions(req);
  if (options) return options;
  if (req.method !== "POST") return jsonResponse({ error: "Method not allowed" }, 405);

  const auth = await requireAuthUser(req);
  if ("error" in auth) return jsonResponse({ error: auth.error }, auth.status);

  let body: z.infer<typeof bodySchema>;
  try {
    body = bodySchema.parse(await req.json());
  } catch {
    return jsonResponse({ error: "Invalid payload" }, 400);
  }

  const service = createServiceClient();
  const { data: profile } = await service
    .from("user_profiles")
    .select("tenant_id, role")
    .eq("id", auth.user.id)
    .single();
  const roles = (profile?.role as string[] | null) ?? [];
  const isOwner = roles.includes("super_admin");

  if (body.action === "send_help_answer") {
    if (!isOwner) return jsonResponse({ error: "Forbidden" }, 403);
    const result = await sendHelpAnswer(service, body.id);
    if (result === "sent") return jsonResponse({ ok: true });
    if (result === "off") return jsonResponse({ error: "sending_off" }, 403);
    return jsonResponse({ error: result }, 409);
  }

  const { data: found } = await service.from("studio_feedback").select(IDEA_COLUMNS).eq("id", body.id).eq("kind", "idea").maybeSingle();
  const row = found as IdeaRow | null;
  if (!row || !row.idea_stage) return jsonResponse({ error: "not_found" }, 404);

  if (body.action === "decide") {
    if (!isOwner) return jsonResponse({ error: "Forbidden" }, 403);
    const ok = await ownerDecide(service, row, body.decision, body.note ?? "");
    return ok ? jsonResponse({ ok: true }) : jsonResponse({ error: "not_open" }, 409);
  }

  // Studio actions: an admin of the idea's own studio.
  const isStudioAdmin = roles.includes("tenant_admin") || isOwner;
  if (!isStudioAdmin || profile?.tenant_id !== row.tenant_id) return jsonResponse({ error: "not_found" }, 404);

  if (body.action === "accept") {
    const ok = await studioAccept(service, row);
    // Already accepted (a second click on the email button) is fine: show where it stands.
    if (!ok && row.idea_stage !== "with_owner") return jsonResponse({ error: "not_open" }, 409);
  } else if (body.action === "suggest") {
    const result = await studioSuggest(service, row, body.text);
    if (result === "not_open") return jsonResponse({ error: "not_open" }, 409);
  }

  const { data: fresh } = await service.from("studio_feedback").select(IDEA_COLUMNS).eq("id", row.id).single();
  const now = (fresh ?? row) as IdeaRow;
  const plan = now.idea_plan;
  return jsonResponse({
    ok: true,
    idea: {
      id: now.id,
      message: now.message,
      stage: now.idea_stage,
      plan: plan ? { what: plan.what, where: plan.where, todo: plan.todo } : null,
      rounds: now.idea_rounds,
      maxRounds: MAX_CHANGE_ROUNDS,
    },
  });
}));
