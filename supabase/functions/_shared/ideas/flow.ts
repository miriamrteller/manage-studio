/**
 * Studio ideas (owner, 21 and 22 Dec 2026): the steps, from a studio's idea to the feature going live.
 *
 * drafting means the idea waits for its plan. The studio is told at once that the idea arrived;
 * the scheduled planning run reads the code and hands the plan to the idea-plan function
 * (acceptPlan), which emails it. A plan that hasn't come within PLAN_WAIT_HOURS goes to the
 * owner as the studio's own words.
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
  receivedEmail,
} from "./copy.ts";
import { type IdeaPlan, type IdeaStage, MAX_OWNER_NOTE_CHARS, type PlanFit } from "../email-dist/ideas.js";
import { MAX_CHANGE_ROUNDS, type ModelPlan, PLAN_WAIT_HOURS, STUDIO_ANSWER_DAYS } from "./plan.ts";

// deno-lint-ignore no-explicit-any -- the service client's builder types are not worth threading through
type Service = { from: (t: string) => any };

export const IDEA_RELEASE_ID = "idea_plans";
export const IDEA_COLUMNS =
  "id, tenant_id, sent_by, message, idea_stage, idea_plan, idea_rounds, idea_changes, idea_language, idea_draft_attempts, idea_plan_sent_at, idea_decided_at, idea_live_at, updated_at";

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
  updated_at?: string;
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

/** The idea arrived: tell the studio, with a link to its page, that a plan follows within a day. */
export async function sendReceived(service: Service, row: IdeaRow): Promise<boolean> {
  return await send(await studioRecipient(service, row), receivedEmail({ language: languageFor(row), pageUrl: await ideaPageUrl(service, row) }));
}

/**
 * The planning run's plan for an idea waiting in drafting: store it and email it to the studio.
 * After the last round of changes the plan is final: the studio gets the final plan and it goes
 * to the owner. "not_open" when the idea isn't waiting for a plan (already planned, or gone).
 */
export async function acceptPlan(service: Service, row: IdeaRow, plan: ModelPlan, fullPlan: string): Promise<"sent" | "final" | "not_open"> {
  if (row.idea_stage !== "drafting") return "not_open";
  const language = languageFor(row);
  const to = await studioRecipient(service, row);
  if (row.idea_rounds >= MAX_CHANGE_ROUNDS) {
    const stored = await service.from("studio_feedback").update({ idea_full_plan: fullPlan }).eq("id", row.id).eq("idea_stage", "drafting");
    if (stored.error) return "not_open";
    const moved = await toOwner(service, row, "drafting", plan);
    if (!moved) return "not_open";
    await send(to, finalPlanEmail({ language, plan }));
    return "final";
  }
  const moved = await move(service, row.id, "drafting", {
    idea_stage: "with_studio",
    idea_plan: plan,
    idea_full_plan: fullPlan,
    idea_plan_sent_at: new Date().toISOString(),
  });
  if (!moved) return "not_open";
  await send(to, planEmail({ language, plan, round: row.idea_rounds, pageUrl: await ideaPageUrl(service, row) }));
  return "sent";
}

/** The studio pressed "Yes, that's it". */
export async function studioAccept(service: Service, row: IdeaRow): Promise<boolean> {
  if (row.idea_stage !== "with_studio") return false;
  return await toOwner(service, row, "with_studio", row.idea_plan);
}

/** The studio sent changes: back to the planning run for a new plan (one of at most 2 rounds). */
export async function studioSuggest(service: Service, row: IdeaRow, text: string): Promise<"planning" | "not_open"> {
  if (row.idea_stage !== "with_studio" || row.idea_rounds >= MAX_CHANGE_ROUNDS) return "not_open";
  const changes = [...(row.idea_changes ?? []), text.trim()];
  const rounds = row.idea_rounds + 1;
  const moved = await move(service, row.id, "with_studio", {
    idea_stage: "drafting",
    idea_changes: changes,
    idea_rounds: rounds,
    idea_draft_attempts: 0,
  });
  return moved ? "planning" : "not_open";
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
 * The hourly run: ideas with no plan after PLAN_WAIT_HOURS and plans the studio hasn't answered
 * in 7 days go to the owner, and ideas whose feature reached the studio are marked live and emailed.
 */
export async function runIdeaSteps(service: Service, now = new Date()): Promise<Record<string, number>> {
  const counts = { no_plan: 0, timed_out: 0, live: 0 };

  // No plan from the planning run in time: the owner gets the idea as the studio's own words
  // (with the last plan, after a round of changes), so an idea never waits for ever.
  const planDue = new Date(now.getTime() - PLAN_WAIT_HOURS * 60 * 60 * 1000).toISOString();
  const { data: drafting } = await service
    .from("studio_feedback")
    .select(IDEA_COLUMNS)
    .eq("idea_stage", "drafting")
    .lt("updated_at", planDue)
    .limit(20);
  for (const row of (drafting ?? []) as IdeaRow[]) {
    if (await toOwner(service, row, "drafting", row.idea_plan)) counts.no_plan++;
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
