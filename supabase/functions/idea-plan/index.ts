import { jsonResponse } from "../_shared/edge-runtime/cors.ts";
import { createServiceClient } from "../_shared/edge-runtime/supabase.ts";
import { withMonitoring } from "../_shared/monitoring.ts";
import { acceptPlan, IDEA_COLUMNS, type IdeaRow } from "../_shared/ideas/flow.ts";
import { parsePlan, submissionSchema } from "../_shared/ideas/plan.ts";
import { plannerKeyOk } from "../_shared/ideas/planner-key.ts";
import { acceptHelpAnswer, helpAnswerSchema } from "../_shared/help-answers/answers.ts";
import { acceptBugNotice, bugNoticeSchema } from "../_shared/bugs/notices.ts";

/**
 * idea-plan — the planning run hands in the plan for one studio idea (owner, 22 Dec 2026).
 *
 * The scheduled planning run reads OpalSwift's code, writes the full plan and the studio's
 * three lines, and posts them here: { id, plan, full_plan }. This is the only thing it can
 * write: the plan is checked, stored only on an idea still waiting for its plan (drafting),
 * and emailed to the studio (or, after the last round of changes, sent on to the owner).
 *
 * The same key hands in the answer to a help question Ask OpalSwift couldn't answer:
 * { help_answer: { id, answer, fixed_note } } (_shared/help-answers/answers.ts). Folded in here
 * because Edge Functions are capped at 99.
 *
 * The same key hands in a confirmed bug's notice for one studio: { bug_notice: { tenant_id,
 * issue, feedback_id?, text: { en, he } } } (_shared/bugs/notices.ts). Folded in here because
 * Edge Functions are capped at 99 (owner, 27 Dec 2026: emails when a bug is confirmed and fixed).
 *
 * Auth: the planner key (_shared/ideas/planner-key.ts), as `x-idea-plan-key: <key>` or
 * `Authorization: Bearer <key>`. Only its SHA-256 is in the code, so the key has one copy.
 */
Deno.serve(withMonitoring("idea-plan", async (req) => {
  if (req.method !== "POST") return jsonResponse({ error: "Method not allowed" }, 405);
  if (!(await plannerKeyOk(req))) return jsonResponse({ error: "Unauthorized" }, 401);

  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return jsonResponse({ error: "Invalid payload", detail: "not JSON" }, 400);
  }

  if (raw && typeof raw === "object" && "help_answer" in raw) {
    const answer = helpAnswerSchema.safeParse((raw as { help_answer: unknown }).help_answer);
    if (!answer.success) return jsonResponse({ error: "Invalid payload", detail: answer.error.message.slice(0, 500) }, 400);
    const result = await acceptHelpAnswer(createServiceClient(), answer.data);
    return result === "stored" ? jsonResponse({ ok: true, result }) : jsonResponse({ error: "not_open" }, 409);
  }

  if (raw && typeof raw === "object" && "bug_notice" in raw) {
    const notice = bugNoticeSchema.safeParse((raw as { bug_notice: unknown }).bug_notice);
    if (!notice.success) return jsonResponse({ error: "Invalid payload", detail: notice.error.message.slice(0, 500) }, 400);
    const result = await acceptBugNotice(createServiceClient(), notice.data);
    if (result === "not_found") return jsonResponse({ error: "not_found" }, 404);
    if (result === "exists") return jsonResponse({ error: "exists" }, 409);
    return jsonResponse({ ok: true, result });
  }

  let body;
  try {
    body = submissionSchema.parse(raw);
  } catch (err) {
    const detail = err instanceof Error ? err.message.slice(0, 500) : "invalid";
    return jsonResponse({ error: "Invalid payload", detail }, 400);
  }

  const service = createServiceClient();
  const [{ data: found }, { data: skins }] = await Promise.all([
    service.from("studio_feedback").select(IDEA_COLUMNS).eq("id", body.id).eq("kind", "idea").maybeSingle(),
    service.from("verticals").select("id").eq("is_active", true),
  ]);
  const row = found as IdeaRow | null;
  if (!row || !row.idea_stage) return jsonResponse({ error: "not_found" }, 404);

  const plan = parsePlan(body.plan, ((skins ?? []) as Array<{ id: string }>).map((s) => s.id));
  if (!plan) return jsonResponse({ error: "Invalid plan" }, 400);

  const result = await acceptPlan(service, row, plan, body.full_plan);
  if (result === "not_open") return jsonResponse({ error: "not_open", stage: row.idea_stage }, 409);
  return jsonResponse({ ok: true, result });
}));
