import { BaseService } from '@/services/base.service';
import { supabase } from '@/lib/supabase';
import type { Tenant } from '@shared/schemas';
import { leadContact, type ConvertedClient } from '@shared/leadContact';
import type { StoredAnswer } from '@shared/index';
import type { LeadChannel } from '@shared/leadChannels';

/**
 * CRM leads — pipeline inquiries, a separate entity from students/families
 * (docs/plans/crm-lead-capture-channels.md). Tenant admins have full DML
 * under RLS; this service is deliberately thin over the `leads` table.
 * No `won` stage: winning is conversion (converted_account_id), phase 3.
 */

/** Every stage the database accepts (leads_stage_check). */
export const LEAD_STAGES = ['new', 'contacted', 'qualified', 'proposal', 'trial_booked', 'trial_done', 'won', 'lost'] as const;
export type LeadStage = (typeof LEAD_STAGES)[number];

/** Without classes (projects, appointments): lead → quote → job. Won = converted to a job. */
export const PHOTOGRAPHER_STAGES: readonly LeadStage[] = ['new', 'contacted', 'qualified', 'proposal', 'lost'];
/** Studios with Classes: trial, then enrolled (won). */
export const CLASS_STAGES: readonly LeadStage[] = ['new', 'contacted', 'trial_booked', 'trial_done', 'won', 'lost'];

/**
 * The stages a studio picks from, by its "How do clients work with you?" ticks (owner,
 * 13 Nov 2026: the feature set decides, not the business type): trial stages with Classes,
 * quote stages otherwise. A lead already in another stage keeps it in its list.
 */
export function stagesFor(teachesClasses: boolean, current?: LeadStage): readonly LeadStage[] {
  const base = teachesClasses ? CLASS_STAGES : PHOTOGRAPHER_STAGES;
  return current && !base.includes(current) ? [...base, current] : base;
}


export interface Lead {
  id: string;
  name: string;
  company: string | null;
  email: string | null;
  phone: string | null;
  stage: LeadStage;
  channel: LeadChannel;
  /** The studio's own "came from" name (client_sources); channel is then 'other'. */
  source_id?: string | null;
  /** Who sent them: a client of the studio, or a name as typed. */
  referred_by_person_id?: string | null;
  referred_by_name?: string | null;
  /** Campaign tag from the enquiry link (?campaign=), set on creation. */
  campaign: string | null;
  /** Named form the lead came from (lead_forms.id), if any. */
  form_id: string | null;
  /** Enquiry-form answers mapped to columns (step 2b). */
  child_name: string | null;
  child_birth_date: string | null;
  event_date: string | null;
  /** Other enquiry-form answers: { key: { label, value, display? } }. */
  answers: Record<string, StoredAnswer> | null;
  interest: string | null;
  offering_id: string | null;
  deal_value_minor: number | null;
  note: string | null;
  next_follow_up_at: string | null;
  last_contacted_at: string | null;
  last_communication_note: string | null;
  marketing_consent: boolean;
  converted_account_id: string | null;
  /** The enrolment this lead became (auto-linked on enrolment, or by hand). */
  converted_engagement_id: string | null;
  /** A possible matching enrolment, when several leads matched; confirm by hand. */
  suggested_engagement_id: string | null;
  /** Free trial asked for on the enquiry form ("Yes" to a trial question). */
  trial_requested_at?: string | null;
  /** Who comes to the trial; set once they start signing. */
  trial_person_id?: string | null;
  /** The signed form for the trial. Set = the trial is booked. */
  trial_waiver_evidence_id?: string | null;
  created_at: string;
}

/** An enrolment, as the leads page names it. */
export interface EnrolmentChoice {
  id: string;
  person_id: string;
  account_id: string | null;
  student: string;
  offering: string;
  created_at: string;
}

export interface LeadCreateInput {
  name: string;
  email?: string | null;
  phone?: string | null;
  channel: LeadChannel;
  source_id?: string | null;
  referred_by_person_id?: string | null;
  referred_by_name?: string | null;
  interest?: string | null;
  deal_value_minor?: number | null;
  note?: string | null;
  next_follow_up_at?: string | null;
  marketing_consent?: boolean;
}

const LEAD_COLUMNS =
  'id, name, company, email, phone, stage, channel, source_id, referred_by_person_id, referred_by_name, campaign, form_id, child_name, child_birth_date, event_date, answers, interest, offering_id, deal_value_minor, note, ' +
  'next_follow_up_at, last_contacted_at, last_communication_note, marketing_consent, ' +
  'converted_account_id, converted_engagement_id, suggested_engagement_id, ' +
  'trial_requested_at, trial_person_id, trial_waiver_evidence_id, created_at';

/**
 * The client a lead became, read for its current name, email and phone
 * (one record, not a copy: see @shared/leadContact).
 */
export const CONVERTED_CLIENT =
  'converted_client:accounts!leads_converted_account_id_fkey(person:people!accounts_person_id_fkey(name, email, contact_preferences(whatsapp_number)))';

type One<T> = T | T[] | null | undefined;
const one = <T,>(v: One<T>): T | null => (Array.isArray(v) ? (v[0] ?? null) : (v ?? null));

type ClientEmbed = {
  person: One<{ name: string | null; email: string | null; contact_preferences?: One<{ whatsapp_number: string | null }> }>;
};
type LeadWithClient = Lead & { converted_client?: One<ClientEmbed> };

export function withClientContact(row: LeadWithClient): Lead {
  const { converted_client, ...lead } = row;
  const person = one(one(converted_client)?.person);
  const client: ConvertedClient | null = person
    ? { name: person.name, email: person.email, phone: one(person.contact_preferences)?.whatsapp_number ?? null }
    : null;
  return leadContact(lead, client);
}

/** Why a lead can't be deleted (shown to the admin in plain words). */
export type LeadDeleteBlock = 'converted' | 'has_quote_or_job' | 'not_deleted';

export class LeadDeleteError extends Error {
  constructor(public readonly reason: LeadDeleteBlock) {
    super(reason);
    this.name = 'LeadDeleteError';
  }
}

/** A lead that became a client stays: it is the record of where the client came from. */
export function isConvertedLead(lead: Pick<Lead, 'converted_account_id' | 'converted_engagement_id'>): boolean {
  return Boolean(lead.converted_account_id || lead.converted_engagement_id);
}

export class LeadService extends BaseService {
  static async list(tenant: Tenant): Promise<Lead[]> {
    return this.withRetry(async () => {
      const { data, error } = await supabase
        .from('leads')
        .select(`${LEAD_COLUMNS}, ${CONVERTED_CLIENT}`)
        .eq('tenant_id', tenant.id)
        .order('created_at', { ascending: false })
        .limit(500);
      if (error) throw new Error(error.message);
      // The column list is a runtime string, so supabase-js cannot infer the
      // row shape — Lead mirrors LEAD_COLUMNS by hand.
      return ((data ?? []) as unknown as LeadWithClient[]).map(withClientContact);
    }, 'LeadService.list');
  }

  static async create(tenant: Tenant, input: LeadCreateInput): Promise<Lead> {
    return this.withRetry(async () => {
      const { data, error } = await supabase
        .from('leads')
        .insert({
          tenant_id: tenant.id,
          name: input.name.trim(),
          email: input.email?.trim().toLowerCase() || null,
          phone: input.phone?.trim() || null,
          stage: 'new',
          channel: input.channel,
          source_id: input.source_id ?? null,
          referred_by_person_id: input.referred_by_person_id ?? null,
          referred_by_name: input.referred_by_person_id ? null : input.referred_by_name?.trim() || null,
          interest: input.interest?.trim() || null,
          deal_value_minor: input.deal_value_minor ?? null,
          note: input.note?.trim() || null,
          next_follow_up_at: input.next_follow_up_at || null,
          marketing_consent: input.marketing_consent ?? false,
        })
        .select(LEAD_COLUMNS)
        .single();
      if (error) throw new Error(error.message);
      return data as unknown as Lead;
    }, 'LeadService.create');
  }

  /**
   * Link a lead to an enrolment by hand: won, converted to the student's
   * family account. Other leads that only suggested this enrolment let go of it.
   */
  static async linkToEnrolment(tenant: Tenant, leadId: string, choice: EnrolmentChoice): Promise<void> {
    return this.withRetry(async () => {
      if (!choice.account_id) throw new Error('This student has no family account yet.');
      const { error } = await supabase
        .from('leads')
        .update({
          stage: 'won',
          converted_account_id: choice.account_id,
          converted_at: new Date().toISOString(),
          converted_engagement_id: choice.id,
          suggested_engagement_id: null,
        })
        .eq('id', leadId)
        .eq('tenant_id', tenant.id)
        .is('converted_account_id', null);
      if (error) throw new Error(error.message);
      await supabase
        .from('leads')
        .update({ suggested_engagement_id: null })
        .eq('tenant_id', tenant.id)
        .eq('suggested_engagement_id', choice.id);
    }, 'LeadService.linkToEnrolment');
  }

  /** Clear a wrong suggestion. */
  static async dismissSuggestion(tenant: Tenant, leadId: string): Promise<void> {
    return this.withRetry(async () => {
      const { error } = await supabase
        .from('leads')
        .update({ suggested_engagement_id: null })
        .eq('id', leadId)
        .eq('tenant_id', tenant.id);
      if (error) throw new Error(error.message);
    }, 'LeadService.dismissSuggestion');
  }

  /** Recent class enrolments (newest first), optionally only these ids, for naming and linking. */
  static async enrolments(tenant: Tenant, ids?: string[]): Promise<EnrolmentChoice[]> {
    return this.withRetry(async () => {
      let query = supabase
        .from('engagements')
        .select('id, person_id, created_at, people(name, account_id), offerings!inner(name, offering_type)')
        .eq('tenant_id', tenant.id)
        .eq('offerings.offering_type', 'class')
        .order('created_at', { ascending: false });
      query = ids ? query.in('id', ids) : query.limit(300);
      const { data, error } = await query;
      if (error) throw new Error(error.message);
      type Row = {
        id: string;
        person_id: string;
        created_at: string;
        people: { name: string; account_id: string | null } | null;
        offerings: { name: string } | null;
      };
      return ((data ?? []) as unknown as Row[]).map((r) => ({
        id: r.id,
        person_id: r.person_id,
        account_id: r.people?.account_id ?? null,
        student: r.people?.name ?? '—',
        offering: r.offerings?.name ?? '—',
        created_at: r.created_at,
      }));
    }, 'LeadService.enrolments');
  }

  static async updateFollowUp(tenant: Tenant, id: string, day: string | null): Promise<void> {
    return this.withRetry(async () => {
      const { error } = await supabase
        .from('leads')
        .update({ next_follow_up_at: day })
        .eq('id', id)
        .eq('tenant_id', tenant.id);
      if (error) throw new Error(error.message);
    }, 'LeadService.updateFollowUp');
  }

  static async updateStage(tenant: Tenant, id: string, stage: LeadStage): Promise<void> {
    return this.withRetry(async () => {
      const { error } = await supabase
        .from('leads')
        .update({ stage })
        .eq('id', id)
        .eq('tenant_id', tenant.id);
      if (error) throw new Error(error.message);
    }, 'LeadService.updateStage');
  }

  /**
   * Delete a lead (tenant admins; RLS leads_admin_manage). Its consent records
   * go with it (ON DELETE CASCADE). A quote or job pointing at the lead blocks
   * the delete (foreign key), so we check first and say so.
   */
  static async remove(tenant: Tenant, id: string): Promise<void> {
    const [quotes, jobs] = await Promise.all([
      supabase.from('quotes').select('id', { count: 'exact', head: true }).eq('lead_id', id),
      supabase.from('job_details').select('engagement_id', { count: 'exact', head: true }).eq('lead_id', id),
    ]);
    if (quotes.error) throw new Error(quotes.error.message);
    if (jobs.error) throw new Error(jobs.error.message);
    if ((quotes.count ?? 0) + (jobs.count ?? 0) > 0) throw new LeadDeleteError('has_quote_or_job');
    const { error, count } = await supabase
      .from('leads')
      .delete({ count: 'exact' })
      .eq('id', id)
      .eq('tenant_id', tenant.id);
    if (error) {
      if (error.code === '23503') throw new LeadDeleteError('has_quote_or_job');
      throw new Error(error.message);
    }
    if (count === 0) throw new LeadDeleteError('not_deleted');
  }
}
