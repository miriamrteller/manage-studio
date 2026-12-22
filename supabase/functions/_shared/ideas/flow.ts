/**
 * Studio ideas (owner, 21 Dec 2026): the steps, from a studio's idea to the feature going live.
 *
 *   drafting -> with_studio -> (up to 2 rounds of changes) -> with_owner -> building -> live
 *                                                                        \-> declined
 *
 * The owner is told only when the studio's version is final: the studio said "Yes, that's it",
 * used its last round of changes, or did not answer within 7 days. Every studio email says the
 * plan still needs OpalSwift's decision. Approved ideas are built by the scheduled build task;
 * the release list (packages/shared/src/releases.ts, `idea`) says when each one went live.
 *
 * Every write here uses the service role. A step only moves an idea from the stage it expects
 * (the update is filtered on it), so a double click or two runs at once cannot send twice.
 */
import Anthropic from "npm:@anthropic-ai/sdk@1.13.0";
import { AI_MODEL } from "../ai-model.ts";
import { sendHtmlEmail } from "../email-client.ts";
import { tenantBaseUrl, tenantBaseUrlFor, TENANT_URL_COLUMNS } from "../tenant-url.ts";
import { DEFAULT_SUPPORT_EMAIL } from "../problem-report-email.ts";
import { languageOf, type Language } from "../email-dist/i18n/languages.js";
import { ALWAYS_EARLY_SUBDOMAINS, isReleaseIdFor, RELEASES, type Release, arrivalFor } from "../email-dist/releases.js";
import { studioDate } from "../email-dist/studioTime.js";
import {
  buildingEmail,
  declinedEmail,
  finalPlanEmail,
  type IdeaEmail,
  liveEmail,
  ownerDecideEmail,
  planEmail,
} from "./copy.ts";
import { type IdeaPlan, type IdeaStage, MAX_OWNER_NOTE_CHARS, type PlanFit } from "../email-dist/ideas.js";
import { findPages, pagesText } from "../app-pages.ts";
import { MAX_CHANGE_ROUNDS, type ModelPlan, PLAN_MAX_TOKENS, type PlanModel, STUDIO_ANSWER_DAYS, writePlan } from "./plan.ts";

// deno-lint-ignore no-explicit-any -- the service client's builder types are not worth threading through
type Service = { from: (t: string) => any };

export const IDEA_RELEASE_ID = "idea_plans";
/** Plans that fail this many times go to the owner as the studio's own words. */
export const MAX_DRAFT_ATTEMPTS = 3;

export const IDEA_COLUMNS =
  "id, tenant_id, sent_by, message, idea_stage, idea_plan, idea_rounds, idea_changes, idea_language, idea_draft_attempts, idea_plan_sent_at, idea_decided_at, idea_live_at";

export interface IdeaRow {
  id: string;
  tenant_id: string;
  sent_by: string | null;
  message: string;
  idea_stage: IdeaStage | null;
  idea_plan: IdeaPlan | null;
  idea_rounds: number;
  idea_changes: string[];
  idea_language: Language | null;
  idea_draft_attempts: number;
  idea_plan_sent_at: string | null;
  idea_decided_at: string | null;
  idea_live_at: string | null;
}

/** The studio gets new features early: its own switch or OpalSwift HQ (same rule as the app). */
export function isEarlyTenant(t: { early_features?: boolean | null; subdomain?: string | null }): boolean {
  return t.early_features === true || ALWAYS_EARLY_SUBDOMAINS.has((t.subdomain ?? "").toLowerCase());
}

/** True when the idea flow has reached this studio (release list, early switch). */
export function ideaFlowOn(t: { early_features?: boolean | null; subdomain?: string | null }, today = studioDate()): boolean {
  return isReleaseIdFor(IDEA_RELEASE_ID, today, isEarlyTenant(t));
}

/** The release built from this idea, if any. */
export function releaseForIdea(ideaId: string, releases: readonly Release[] = RELEASES): Release | null {
  return releases.find((r) => r.idea === ideaId) ?? null;
}

/** The model call in production. Null when no API key is set (plans then wait for the cron). */
export function anthropicPlanModel(): PlanModel | null {
  const apiKey = Deno.env.get("ANTHROPIC_API_KEY")?.trim();
  if (!apiKey) return null;
  const client = new Anthropic({ apiKey });
  return async ({ system, user, schema }) => {
    const message = await client.messages.create({
      model: AI_MODEL,
      max_tokens: PLAN_MAX_TOKENS,
      system: [{ type: "text", text: system, cache_control: { type: "ephemeral" } }],
      messages: [{ role: "user", content: user }],
      output_config: { effort: "low", format: { type: "json_schema", schema } },
    });
    if (message.stop_reason === "refusal") return null;
    return message.content.find((b): b is Anthropic.TextBlock => b.type === "text")?.text ?? null;
  };
}

/** Sends one email from OpalSwift. Never throws: a failed email is logged. */
async function send(to: string | null | undefined, email: IdeaEmail): Promise<boolean> {
  const from = Deno.env.get("NOTIFICATION_FROM_EMAIL")?.trim();
  if (!from || !to) {
    console.error("ideas: email not sent", !from ? "NOTIFICATION_FROM_EMAIL is not set" : "no recipient");
    return false;
  }
  const replyTo = Deno.env.get("SUPPORT_EMAIL")?.trim() || DEFAULT_SUPPORT_EMAIL;
  try {
    await sendHtmlEmail({ to, from, replyTo, subject: email.subject, html: email.html });
    return true;
  } catch (err) {
    console.error("ideas: email failed", err instanceof Error ? err.message : err);
    return false;
  }
}

/** The studio admin who sent the idea, or else any admin of the studio. */
async function studioRecipient(service: Service, row: IdeaRow): Promise<string | null> {
  if (row.sent_by) {
    const { data } = await service.from("user_profiles").select("email").eq("id", row.sent_by).maybeSingle();
    if (data?.email) return data.email as string;
  }
  const { data } = await service
    .from("user_profiles")
    .select("email")
    .eq("tenant_id", row.tenant_id)
    .contains("role", ["tenant_admin"])
    .eq("is_platform_support", false)
    .not("email", "is", null)
    .limit(1)
    .maybeSingle();
  return (data?.email as string | undefined) ?? null;
}

const languageFor = (row: IdeaRow): Language => languageOf(row.idea_language, "he");

/** The studio's page for this idea: plan, "Yes, that's it" and "Suggest changes". */
export async function ideaPageUrl(service: Service, row: Pick<IdeaRow, "id" | "tenant_id">): Promise<string> {
  return `${(await tenantBaseUrlFor(service, row.tenant_id)).replace(/\/+$/, "")}/admin/ideas/${row.id}`;
}

/** Platform > Feedback, on the platform owner's own studio site. */
async function ownerFeedbackUrl(service: Service): Promise<string> {
  const { data } = await service
    .from("user_profiles")
    .select(`tenants(${TENANT_URL_COLUMNS})`)
    .contains("role", ["super_admin"])
    .eq("is_platform_support", false)
    .not("tenant_id", "is", null)
    .limit(1)
    .maybeSingle();
  const tenant = (data as { tenants?: { subdomain: string; custom_domain: string | null } | null } | null)?.tenants;
  return `${tenantBaseUrl(tenant?.subdomain ? tenant : "hq").replace(/\/+$/, "")}/platform/feedback`;
}

/** Moves the idea only if it is still at `from`. True when this call moved it. */
async function move(service: Service, id: string, from: IdeaRow["idea_stage"], patch: Record<string, unknown>): Promise<boolean> {
  const { data, error } = await service
    .from("studio_feedback")
    .update(patch)
    .eq("id", id)
    .eq("idea_stage", from)
    .select("id");
  if (error) {
    console.error("ideas: update failed", error.message);
    return false;
  }
  return Array.isArray(data) && data.length > 0;
}

/** Writes the plan for the idea (first time, or after changes). Null when it failed. */
async function draft(service: Service, row: IdeaRow, model: PlanModel | null): Promise<ModelPlan | null> {
  if (!model) return null;
  const [{ data: tenant }, { data: skins }, { data: features }] = await Promise.all([
    service.from("tenants").select("skin, verticals(display_name)").eq("id", row.tenant_id).single(),
    service.from("verticals").select("id, display_name").eq("is_active", true).order("sort_order"),
    service.from("feature_definitions").select("key, description").is("deprecated_at", null).order("key"),
  ]);
  const skin = (tenant?.skin as string | undefined) ?? "general";
  const skinList = ((skins ?? []) as Array<{ id: string; display_name: string }>).map((s) => ({ id: s.id, name: s.display_name }));
  return await writePlan(model, {
    pages: ideaPages(row, skin),
    idea: row.message,
    language: languageFor(row),
    skin,
    skinName: (tenant as { verticals?: { display_name?: string } | null } | null)?.verticals?.display_name ?? skin,
    skins: skinList.length ? skinList : [{ id: skin, name: skin }],
    features: (features ?? []) as Array<{ key: string; description: string }>,
    previous: row.idea_plan,
    changes: row.idea_changes ?? [],
  });
}

/**
 * The app pages that best match the idea and its changes (Ask OpalSwift's app map, plain word
 * matching, no extra model call), so the plan's check knows what is really built. Every page
 * counts (no menu): the idea may be about a part of OpalSwift this studio hasn't switched on.
 */
export function ideaPages(row: Pick<IdeaRow, "message" | "idea_changes">, skin: string): string {
  const text = [row.message, ...(row.idea_changes ?? [])].join(" ");
  const language: Language = /[\u05d0-\u05ea]/.test(text) ? "he" : "en";
  return pagesText(findPages(text, language, skin, null));
}

/** How many studios on OpalSwift are each kind of business the plan fits. */
async function fitCounts(service: Service, fits: readonly string[]): Promise<PlanFit[]> {
  if (!fits.length) return [];
  const [{ data: tenants }, { data: skins }] = await Promise.all([
    service.from("tenants").select("skin").in("skin", fits).in("sub_status", ["trialing", "active"]),
    service.from("verticals").select("id, display_name").in("id", fits),
  ]);
  const names = new Map(((skins ?? []) as Array<{ id: string; display_name: string }>).map((s) => [s.id, s.display_name]));
  return fits.map((skin) => ({
    skin,
    name: names.get(skin) ?? skin,
    studios: ((tenants ?? []) as Array<{ skin: string }>).filter((t) => t.skin === skin).length,
  }));
}

/** The studio's version is final: hand it to the owner and email her. */
async function toOwner(service: Service, row: IdeaRow, from: IdeaRow["idea_stage"], plan: IdeaPlan | null): Promise<boolean> {
  const withCounts = plan ? { ...plan, fit_counts: await fitCounts(service, plan.fits) } : null;
  const moved = await move(service, row.id, from, { idea_stage: "with_owner", idea_plan: withCounts });
  if (!moved) return false;
  const { data: tenant } = await service.from("tenants").select("name").eq("id", row.tenant_id).single();
  const to = Deno.env.get("SUPPORT_EMAIL")?.trim() || DEFAULT_SUPPORT_EMAIL;
  await send(
    to,
    ownerDecideEmail({
      studioName: (tenant?.name as string | undefined) ?? "",
      idea: row.message,
      plan: withCounts,
      changes: row.idea_changes ?? [],
      url: await ownerFeedbackUrl(service),
    }),
  );
  return true;
}

/**
 * Writes the plan and emails it to the studio. After the last round of changes the plan is
 * final: the studio gets the final plan and it goes to the owner. When the plan can't be
 * written, the idea stays in drafting for the hourly run; after 3 tries it goes to the owner
 * as the studio's own words.
 */
export async function draftAndSend(service: Service, row: IdeaRow, model: PlanModel | null = anthropicPlanModel()): Promise<"sent" | "final" | "failed"> {
  if (row.idea_stage !== "drafting") return "failed";
  const plan = await draft(service, row, model);
  if (!plan) {
    const attempts = (row.idea_draft_attempts ?? 0) + 1;
    await service.from("studio_feedback").update({ idea_draft_attempts: attempts }).eq("id", row.id).eq("idea_stage", "drafting");
    if (attempts >= MAX_DRAFT_ATTEMPTS) await toOwner(service, { ...row, idea_draft_attempts: attempts }, "drafting", row.idea_plan);
    return "failed";
  }
  const language = languageFor(row);
  const to = await studioRecipient(service, row);
  if (row.idea_rounds >= MAX_CHANGE_ROUNDS) {
    const moved = await toOwner(service, row, "drafting", plan);
    if (moved) await send(to, finalPlanEmail({ language, plan }));
    return "final";
  }
  const moved = await move(service, row.id, "drafting", {
    idea_stage: "with_studio",
    idea_plan: plan,
    idea_plan_sent_at: new Date().toISOString(),
  });
  if (moved) await send(to, planEmail({ language, plan, round: row.idea_rounds, pageUrl: await ideaPageUrl(service, row) }));
  return "sent";
}

/** The studio pressed "Yes, that's it". */
export async function studioAccept(service: Service, row: IdeaRow): Promise<boolean> {
  if (row.idea_stage !== "with_studio") return false;
  return await toOwner(service, row, "with_studio", row.idea_plan);
}

/** The studio sent changes: rewrite the plan (one of at most 2 rounds). */
export async function studioSuggest(service: Service, row: IdeaRow, text: string, model?: PlanModel | null): Promise<"sent" | "final" | "failed" | "not_open"> {
  if (row.idea_stage !== "with_studio" || row.idea_rounds >= MAX_CHANGE_ROUNDS) return "not_open";
  const changes = [...(row.idea_changes ?? []), text.trim()];
  const rounds = row.idea_rounds + 1;
  const moved = await move(service, row.id, "with_studio", {
    idea_stage: "drafting",
    idea_changes: changes,
    idea_rounds: rounds,
    idea_draft_attempts: 0,
  });
  if (!moved) return "not_open";
  return await draftAndSend(service, { ...row, idea_stage: "drafting", idea_changes: changes, idea_rounds: rounds, idea_draft_attempts: 0 }, model);
}

/** The owner tapped Build it or Not doing. The studio is emailed either way. */
export async function ownerDecide(service: Service, row: IdeaRow, decision: "build" | "not_doing", note: string): Promise<boolean> {
  if (row.idea_stage !== "with_owner") return false;
  const building = decision === "build";
  const moved = await move(service, row.id, "with_owner", {
    idea_stage: building ? "building" : "declined",
    status: building ? "planned" : "not_doing",
    idea_decided_at: new Date().toISOString(),
    idea_owner_note: building ? null : note.trim().slice(0, MAX_OWNER_NOTE_CHARS) || null,
  });
  if (!moved) return false;
  const language = languageFor(row);
  await send(await studioRecipient(service, row), building ? buildingEmail(language) : declinedEmail(language, note));
  return true;
}

/**
 * The hourly run: plans that failed are written again, plans the studio hasn't answered in
 * 7 days go to the owner, and ideas whose feature reached the studio are marked live and emailed.
 */
export async function runIdeaSteps(service: Service, now = new Date()): Promise<Record<string, number>> {
  const counts = { drafted: 0, timed_out: 0, live: 0 };
  const model = anthropicPlanModel();

  const fiveMinutesAgo = new Date(now.getTime() - 5 * 60 * 1000).toISOString();
  const { data: drafting } = await service
    .from("studio_feedback")
    .select(IDEA_COLUMNS)
    .eq("idea_stage", "drafting")
    .lt("updated_at", fiveMinutesAgo)
    .limit(20);
  for (const row of (drafting ?? []) as IdeaRow[]) {
    if ((await draftAndSend(service, row, model)) !== "failed") counts.drafted++;
  }

  const expiry = new Date(now.getTime() - STUDIO_ANSWER_DAYS * 24 * 60 * 60 * 1000).toISOString();
  const { data: waiting } = await service
    .from("studio_feedback")
    .select(IDEA_COLUMNS)
    .eq("idea_stage", "with_studio")
    .lt("idea_plan_sent_at", expiry)
    .limit(50);
  for (const row of (waiting ?? []) as IdeaRow[]) {
    if (await toOwner(service, row, "with_studio", row.idea_plan)) counts.timed_out++;
  }

  const builtIds = RELEASES.filter((r) => r.idea).map((r) => r.idea as string);
  if (builtIds.length) {
    const { data: building } = await service
      .from("studio_feedback")
      .select(`${IDEA_COLUMNS}, tenants(early_features, ${TENANT_URL_COLUMNS})`)
      .eq("idea_stage", "building")
      .in("id", builtIds);
    const today = studioDate(now);
    for (const row of (building ?? []) as Array<IdeaRow & { tenants: { early_features: boolean; subdomain: string; custom_domain: string | null } }>) {
      const release = releaseForIdea(row.id);
      if (!release || today < arrivalFor(release, isEarlyTenant(row.tenants))) continue;
      const moved = await move(service, row.id, "building", { idea_stage: "live", status: "done", idea_live_at: now.toISOString() });
      if (!moved) continue;
      counts.live++;
      await send(
        await studioRecipient(service, row),
        liveEmail({ language: languageFor(row), plan: row.idea_plan, url: `${tenantBaseUrl(row.tenants).replace(/\/+$/, "")}/admin` }),
      );
    }
  }
  return counts;
}
