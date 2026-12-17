import { supabase } from '@/lib/supabase';
import { ConsentTemplateSchema, type ConsentTemplate, type Tenant } from '@shared/schemas';
import { TenantDB } from '@/lib/db';
import { readerLanguage } from '@/legal/readerLanguage';
import {
  resolveEnrolmentWaiverGateFromRows,
  type EnrolmentWaiverGateResult as SharedGateResult,
} from '@shared/enrolmentWaiverGate';

async function evidenceIsValidForEnrolment(
  tenant: Tenant,
  evidenceId: string,
  personId: string,
  offeringId: string,
): Promise<boolean> {
  const { data: evidence } = await TenantDB.selectFor('waiver_evidence', tenant)
    .select('id, status, person_id, offering_id')
    .eq('id', evidenceId)
    .maybeSingle();

  return Boolean(
    evidence &&
      evidence.status === 'signed' &&
      evidence.person_id === personId &&
      evidence.offering_id === offeringId,
  );
}

export type EnrolmentWaiverGateResult = SharedGateResult<ConsentTemplate>;

async function latestSignedEvidenceId(tenant: Tenant, personId: string, offeringId: string): Promise<string | null> {
  const { data } = await TenantDB.selectFor('waiver_evidence', tenant)
    .select('id')
    .eq('person_id', personId)
    .eq('offering_id', offeringId)
    .eq('status', 'signed')
    .order('signed_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  return (data?.id as string | undefined) ?? null;
}

async function activeTemplate(tenant: Tenant, personId: string): Promise<ConsentTemplate | null> {
  const { data } = await supabase
    .rpc('pick_active_consent_template', {
      p_tenant_id: tenant.id,
      p_person_id: personId,
      p_language: readerLanguage(),
    })
    .maybeSingle();
  return data ? ConsentTemplateSchema.parse(data) : null;
}

/** Decide whether checkout must show waiver signing (authenticated / parent completion). */
export async function resolveEnrolmentWaiverGate(
  tenant: Tenant,
  input: { engagementId: string; personId: string; offeringId: string },
): Promise<EnrolmentWaiverGateResult> {
  const [{ data: offering }, { data: person }, { data: engagement }] = await Promise.all([
    TenantDB.selectFor('offerings', tenant)
      .select('waiver_required')
      .eq('id', input.offeringId)
      .maybeSingle(),
    TenantDB.selectFor('people', tenant)
      .select('name, date_of_birth')
      .eq('id', input.personId)
      .maybeSingle(),
    TenantDB.selectFor('engagements', tenant)
      .select('waiver_evidence_id')
      .eq('id', input.engagementId)
      .maybeSingle(),
  ]);

  const offeringWaiverRequired = Boolean(offering?.waiver_required);
  const template = offeringWaiverRequired ? await activeTemplate(tenant, input.personId) : null;
  const engagementEvidenceId = template ? ((engagement?.waiver_evidence_id as string | null) ?? null) : null;
  const evidenceValidForEnrolment = engagementEvidenceId
    ? await evidenceIsValidForEnrolment(tenant, engagementEvidenceId, input.personId, input.offeringId)
    : false;
  const recentSignedEvidenceId =
    template && !evidenceValidForEnrolment
      ? await latestSignedEvidenceId(tenant, input.personId, input.offeringId)
      : null;

  return resolveEnrolmentWaiverGateFromRows({
    offeringWaiverRequired,
    personName: (person?.name as string | null) ?? null,
    personDateOfBirth: (person?.date_of_birth as string | null) ?? null,
    engagementEvidenceId,
    evidenceValidForEnrolment,
    recentSignedEvidenceId,
    template,
  });
}
