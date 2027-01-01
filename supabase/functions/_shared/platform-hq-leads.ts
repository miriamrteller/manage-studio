import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";
import { FOUNDER_EMAIL_PARAM, PLATFORM_HQ_SUBDOMAIN } from "./email-dist/platformPlan.js";
import {
  NEWS_CONSENT_VERSION,
  NEWS_CONSENT_WORDING,
  SIGNUP_LEAD_KEY,
  signupLeadAnswer,
  signupLeadMovesOn,
  type SignupLeadStep,
  siteCampaign,
} from "./email-dist/signupLead.js";
import { formatCalendarDay, localeFor } from "./email-dist/format.js";
import { type Language, languageOf } from "./email-dist/i18n/languages.js";
import { studioDate } from "./email-dist/studioTime.js";
import {
  escapeLike,
  LEAD_TENANT_COLUMNS,
  type LeadFields,
  type LeadTenant,
  type FounderOfferPrompt,
  notifyTenantOfLead,
  writeInboundLead,
} from "./crm-contract/lead-ingest-core.ts";
import { tenantBaseUrl } from "./tenant-url.ts";
import { leadEmailNewsAnswers, recordLeadMarketingConsent } from "./crm-contract/lead-marketing-consent.ts";
import { assessLeadSpam } from "./crm-contract/lead-spam.ts";
import { enquiryUsesStudioEmail } from "./crm-contract/studio-own-email.ts";

/**
 * Trial studios show as leads in HQ (25 Dec 2026). A studio that starts the free trial becomes
 * a lead in HQ (OpalSwift's own studio), stage "trial_booked"; when it first pays it becomes
 * "won" (its HQ client is made then, platform-hq-ledger.ts).
 *
 * One person is one lead (29 Dec 2026): someone who left an email on opalswift.com
 * (recordSignupLead) or wrote on its contact form keeps that lead when they open a studio.
 *
 * Sent nothing: no follow-up date, offering or trial class is set, and enrol-reminder-send
 * leaves out every lead in platform_hq_leads. Recording never stops a sign-up or a payment:
 * a failure is logged and the sign-up stands.
 */
export interface TrialLeadInput {
  studioTenantId: string;
  studioName: string;
  subdomain: string;
  ownerName: string;
  email: string | null;
  trialEndsAt: string;
  /** The ?from= tag from the sign-up link, saved as the lead's campaign so HQ can see it. */
  campaign?: string | null;
  /** One of OpalSwift's own test sign-ups (the private list): never asked about a founder place. */
  testSignup?: boolean;
}

async function hqTenant(service: SupabaseClient): Promise<LeadTenant | null> {
  const { data } = await service.from("tenants").select(LEAD_TENANT_COLUMNS).eq("subdomain", PLATFORM_HQ_SUBDOMAIN).maybeSingle();
  return (data as LeadTenant | null) ?? null;
}

/** The last free day in words, in both languages, by the calendar in Israel. */
function trialDay(iso: string, lang: Language): string {
  return formatCalendarDay(studioDate(new Date(iso)), localeFor(lang), { month: "long", year: undefined });
}

function studioAnswer(input: TrialLeadInput) {
  return signupLeadAnswer("studio", { en: trialDay(input.trialEndsAt, "en"), he: trialDay(input.trialEndsAt, "he") });
}

function trialNote(input: TrialLeadInput): string {
  return `Free trial: ${input.subdomain}.opalswift.com, ends ${input.trialEndsAt.slice(0, 10)}`;
}

/**
 * While founder places are left, HQ's alert asks whether to offer this studio one (owner, 1 Jan
 * 2027: "I want me to be in charge of the number, but I need to manually choose who's a founder").
 * The number is the one in Platform → Billing (founder_places_left). Nothing is offered to the
 * studio. A failed count leaves the question out and the alert still goes.
 */
export async function founderOfferFor(service: SupabaseClient, input: TrialLeadInput): Promise<FounderOfferPrompt | null> {
  const email = input.email?.trim();
  if (!email || input.testSignup) return null;
  try {
    const { data, error } = await service.rpc("founder_places_left");
    if (error) throw error;
    const placesLeft = typeof data === "number" ? data : 0;
    if (placesLeft <= 0) return null;
    const base = tenantBaseUrl(PLATFORM_HQ_SUBDOMAIN).replace(/\/+$/, "");
    return { placesLeft, url: `${base}/platform/billing?${FOUNDER_EMAIL_PARAM}=${encodeURIComponent(email)}` };
  } catch (err) {
    console.error("HQ leads: founder places not counted", err);
    return null;
  }
}

/** Pure: the lead's row in HQ. */
export function trialLeadRow(hqId: string, input: TrialLeadInput) {
  return {
    tenant_id: hqId,
    name: input.ownerName.trim() || input.studioName.trim() || "Studio",
    email: input.email?.trim() || null,
    company: input.studioName.trim() || null,
    channel: "website",
    stage: "trial_booked",
    marketing_consent: false,
    note: trialNote(input),
    answers: { [SIGNUP_LEAD_KEY]: studioAnswer(input) },
    campaign: input.campaign?.trim() || null,
  };
}

interface KnownLead {
  id: string;
  name: string;
  stage: string | null;
  company: string | null;
  note: string | null;
  answers: Record<string, unknown> | null;
  campaign: string | null;
}

/**
 * Pure: what opening a studio changes on the lead they already are. Where they came from and
 * their answer about news stay; HQ's own note is kept and the trial is added under it.
 */
export function trialLeadUpdate(known: KnownLead, input: TrialLeadInput) {
  const note = trialNote(input);
  return {
    ...(input.ownerName.trim() ? { name: input.ownerName.trim() } : {}),
    ...(input.studioName.trim() ? { company: input.studioName.trim() } : {}),
    ...(known.stage === "won" ? {} : { stage: "trial_booked" }),
    note: known.note?.trim() ? `${known.note.trim()}\n${note}` : note,
    answers: { ...(known.answers ?? {}), [SIGNUP_LEAD_KEY]: studioAnswer(input) },
    // The sign-up link's tag fills an empty campaign; one the lead already had stays.
    ...(!known.campaign?.trim() && input.campaign?.trim() ? { campaign: input.campaign.trim() } : {}),
  };
}

/** The HQ lead with this email that isn't another studio's: newest first. */
async function leadToMoveOn(service: SupabaseClient, hqId: string, email: string | null): Promise<KnownLead | null> {
  if (!email?.trim()) return null;
  const { data, error } = await service
    .from("leads")
    .select("id, name, stage, company, note, answers, campaign")
    .eq("tenant_id", hqId)
    .ilike("email", escapeLike(email.trim()))
    .order("created_at", { ascending: false })
    .limit(50);
  if (error) throw error;
  const leads = (data ?? []) as KnownLead[];
  if (leads.length === 0) return null;
  const taken = await trialLeadIds(service, hqId);
  return leads.find((l) => !taken.has(l.id)) ?? null;
}

/**
 * Adds the trial studio as an HQ lead, once: the lead they already are, or a new one. HQ is emailed
 * once either way; for someone it already knew, that their studio opened.
 */
export async function addTrialLead(service: SupabaseClient, input: TrialLeadInput): Promise<void> {
  try {
    const hq = await hqTenant(service);
    const hqId = hq?.id;
    if (!hq || !hqId || hqId === input.studioTenantId) return;
    const { data: linked } = await service.from("platform_hq_leads").select("lead_id").eq("tenant_id", input.studioTenantId).maybeSingle();
    if (linked) return;
    const link = (leadId: string) =>
      service.from("platform_hq_leads").insert({ tenant_id: input.studioTenantId, hq_tenant_id: hqId, lead_id: leadId });

    const row = trialLeadRow(hqId, input);
    // Never throws: a failed alert is logged and the sign-up stands.
    const tellHq = (outcome: "created" | "studio_opened", campaign: string | null) =>
      founderOfferFor(service, input).then((founderOffer) =>
        notifyTenantOfLead(service, hq, {
          name: row.name,
          email: row.email,
          phone: null,
          interest: null,
          lastCommunicationNote: trialNote(input),
          campaign,
        }, outcome, null, null, founderOffer)
      );

    const known = await leadToMoveOn(service, hqId, input.email);
    if (known) {
      const { error: linkError } = await link(known.id);
      if (linkError) throw linkError;
      const { error } = await service.from("leads").update(trialLeadUpdate(known, input)).eq("id", known.id);
      if (error) throw error;
      await tellHq("studio_opened", row.campaign ?? known.campaign);
      return;
    }

    const { data: lead, error } = await service.from("leads").insert(row).select("id").single();
    if (error || !lead?.id) throw error ?? new Error("HQ lead not saved");
    const { error: linkError } = await link(lead.id);
    // Another request linked one first: take ours back (that request tells HQ).
    if (linkError) {
      await service.from("leads").delete().eq("id", lead.id);
      return;
    }
    await tellHq("created", row.campaign);
  } catch (err) {
    console.error("HQ leads: trial studio not added", input.studioTenantId, err);
  }
}

/**
 * New sign-up leads an hour, over everyone. A flood of made-up addresses stops here and people
 * still get their sign-up link; one network's limit would shut out homes and schools that share
 * one filtered connection.
 */
export const SIGNUP_LEADS_PER_HOUR = 300;
export const SIGNUP_SOURCE_PREFIX = "signup:";

export interface SignupLeadInput {
  email: string;
  step: Exclude<SignupLeadStep, "studio">;
  /** Their own name, when they typed one. */
  name?: string | null;
  /** The website page the box was on, or "signup" (signupLead.ts SIGNUP_PAGES). */
  page: string | null;
  language: Language;
  /** They ticked news and offers, in this language's words. Null: not ticked, never a "no". */
  consent: { language: Language; ip: string | null; userAgent: string | null } | null;
}

export type SignupLeadOutcome = "created" | "updated" | "spam" | "own_email" | "busy" | "no_hq";

/**
 * Someone left an email beside "Try it free", or asked for the sign-up link: one lead in HQ,
 * moved on from where it was. HQ gets the usual "New lead" email when the lead is new, and "Lead
 * came back" when it already had them.
 */
export async function recordSignupLead(service: SupabaseClient, input: SignupLeadInput): Promise<SignupLeadOutcome> {
  const { data: hq, error: hqError } = await service
    .from("tenants")
    .select(LEAD_TENANT_COLUMNS)
    .eq("subdomain", PLATFORM_HQ_SUBDOMAIN)
    .maybeSingle();
  if (hqError) throw hqError;
  if (!hq) return "no_hq";
  const tenant = hq as unknown as LeadTenant;
  const email = input.email.trim().toLowerCase();
  const typedName = input.name?.trim() || null;

  if (assessLeadSpam({ name: typedName, email }).spam) return "spam";
  if (await enquiryUsesStudioEmail(service, tenant.id, email)) return "own_email";

  const { data: found, error: findError } = await service
    .from("leads")
    .select("id, name, answers")
    .eq("tenant_id", tenant.id)
    .ilike("email", escapeLike(email))
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (findError) throw findError;
  const known = found as { id: string; name: string; answers: Record<string, unknown> | null } | null;

  if (!known) {
    const { count, error } = await service
      .from("leads")
      .select("id", { count: "exact", head: true })
      .eq("tenant_id", tenant.id)
      .like("source_ref", `${SIGNUP_SOURCE_PREFIX}%`)
      .gte("created_at", new Date(Date.now() - 60 * 60 * 1000).toISOString());
    if (error) throw error;
    if ((count ?? 0) >= SIGNUP_LEADS_PER_HOUR) {
      console.error("HQ leads: too many new sign-up emails this hour, not added");
      return "busy";
    }
  }

  const answer = signupLeadAnswer(input.step);
  const fields: LeadFields = {
    // Until they say their name, the part before the @ stands in for it.
    name: typedName ?? email.split("@")[0],
    nameIsGuess: !typedName,
    email,
    phone: null,
    interest: null,
    lastCommunicationNote: null,
  };
  const result = await writeInboundLead(service, tenant, fields, {
    channel: "website",
    sourceRef: `${SIGNUP_SOURCE_PREFIX}${crypto.randomUUID()}`,
    receivedAt: new Date().toISOString(),
    campaign: siteCampaign(input.page),
    language: input.language,
    form: signupLeadMovesOn(known?.answers, input.step)
      ? { columns: {}, answers: { [SIGNUP_LEAD_KEY]: answer } }
      : null,
  });

  if (result.leadId && input.consent) {
    // The same yes sent again (the box, then the link) is one record, not two. And anyone can type
    // anyone's address here, so a tick never undoes a stop that came from the person's own email.
    const now = (await leadEmailNewsAnswers(service, tenant.id, [result.leadId])).get(result.leadId);
    if (now === undefined) {
      await recordLeadMarketingConsent(service, {
        tenantId: tenant.id,
        leadId: result.leadId,
        version: NEWS_CONSENT_VERSION,
        items: [{ kind: "marketing_email", wording: NEWS_CONSENT_WORDING[input.consent.language] }],
        source: "signup",
        ip: input.consent.ip,
        userAgent: input.consent.userAgent,
      });
    }
  }

  // HQ hears about a new person, and about someone it knows who comes back, once a day at most: the
  // box and then the sign-up link are one visit (known-lead-came-back-no-alert, 30 Dec 2026).
  if (result.leadId && result.outcome !== "duplicate") {
    const lang = languageOf(tenant.language_default);
    await notifyTenantOfLead(
      service,
      tenant,
      { ...fields, name: known && !typedName ? known.name : fields.name, interest: answer.display?.[0]?.[lang] ?? null },
      result.outcome === "created" ? "created" : "came_back",
      null,
      `signup-lead:${result.leadId}:${studioDate(new Date())}`,
    );
  }
  return result.outcome === "created" ? "created" : "updated";
}

/** The studio paid: its HQ lead is won. */
export async function markTrialLeadWon(service: SupabaseClient, studioTenantId: string): Promise<void> {
  try {
    const { data: link } = await service.from("platform_hq_leads").select("lead_id").eq("tenant_id", studioTenantId).maybeSingle();
    const leadId = (link as { lead_id?: string } | null)?.lead_id;
    if (!leadId) return;
    await service.from("leads").update({ stage: "won", converted_at: new Date().toISOString() }).eq("id", leadId).neq("stage", "won");
  } catch (err) {
    console.error("HQ leads: lead not marked won", studioTenantId, err);
  }
}

/** Lead ids that are trial studios: never sent a lead email. */
export async function trialLeadIds(service: SupabaseClient, hqTenantId: string): Promise<Set<string>> {
  const { data, error } = await service.from("platform_hq_leads").select("lead_id").eq("hq_tenant_id", hqTenantId);
  if (error) throw error;
  return new Set(((data ?? []) as Array<{ lead_id: string }>).map((r) => r.lead_id));
}
