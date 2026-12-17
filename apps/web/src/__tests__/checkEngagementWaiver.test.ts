import { describe, expect, it, vi, beforeEach } from 'vitest';
import { resolveEnrolmentWaiverGate } from '@/features/enrolment/lib/checkEngagementWaiver';
import { TenantDB } from '@/lib/db';
import { supabase } from '@/lib/supabase';

vi.mock('@/lib/db', () => ({ TenantDB: { selectFor: vi.fn() } }));
vi.mock('@/lib/supabase', () => ({ supabase: { rpc: vi.fn() } }));
vi.mock('@/legal/readerLanguage', () => ({ readerLanguage: () => 'en' }));

const tenant = { id: '00000000-0000-0000-0000-000000000001' } as const;
const input = {
  engagementId: '00000000-0000-0000-0000-000000000301',
  personId: '00000000-0000-0000-0000-000000000101',
  offeringId: '00000000-0000-0000-0000-000000000201',
};
const TEMPLATE = {
  id: '00000000-0000-0000-0000-000000000401',
  tenant_id: tenant.id,
  version: 1,
  name: 'Health declaration',
  content: 'Text',
  version_hash: 'a'.repeat(64),
  status: 'active',
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
};

type Rows = Record<string, unknown[]>;

/** Each table answers its queries in order; unknown queries answer nothing. */
function database(rows: Rows) {
  vi.mocked(TenantDB.selectFor).mockImplementation(((table: string) => {
    const chain = {
      select: () => chain,
      eq: () => chain,
      order: () => chain,
      limit: () => chain,
      maybeSingle: async () => ({ data: rows[table]?.shift() ?? null }),
    };
    return chain;
  }) as never);
}

function activeTemplate(template: unknown) {
  vi.mocked(supabase.rpc).mockReturnValue({ maybeSingle: async () => ({ data: template }) } as never);
}

const signedEvidence = { id: 'evidence-linked', status: 'signed', person_id: input.personId, offering_id: input.offeringId };

describe('resolveEnrolmentWaiverGate', () => {
  beforeEach(() => vi.clearAllMocks());

  it('is not required when the class asks for no waiver', async () => {
    database({
      offerings: [{ waiver_required: false }],
      people: [{ name: 'Student', date_of_birth: '2015-01-01' }],
      engagements: [{ waiver_evidence_id: null }],
    });
    const result = await resolveEnrolmentWaiverGate(tenant as never, input);
    expect(result).toMatchObject({ required: false, isMinorStudent: true, studentName: 'Student' });
    expect(supabase.rpc).not.toHaveBeenCalled();
  });

  it('is not required when the studio has no active form', async () => {
    database({
      offerings: [{ waiver_required: true }],
      people: [{ name: 'Adult', date_of_birth: '1990-01-01' }],
      engagements: [{ waiver_evidence_id: null }],
    });
    activeTemplate(null);
    const result = await resolveEnrolmentWaiverGate(tenant as never, input);
    expect(result).toMatchObject({ required: false, template: null, isMinorStudent: false });
  });

  it('counts the form linked to the enrolment as signed', async () => {
    database({
      offerings: [{ waiver_required: true }],
      people: [{ name: 'Student', date_of_birth: '2015-01-01' }],
      engagements: [{ waiver_evidence_id: 'evidence-linked' }],
      waiver_evidence: [signedEvidence],
    });
    activeTemplate(TEMPLATE);
    const result = await resolveEnrolmentWaiverGate(tenant as never, input);
    expect(result).toMatchObject({ required: true, alreadySigned: true, evidenceId: 'evidence-linked' });
    expect(result.template?.id).toBe(TEMPLATE.id);
  });

  it('falls back to the latest form signed for this class', async () => {
    database({
      offerings: [{ waiver_required: true }],
      people: [{ name: 'Student', date_of_birth: '2015-01-01' }],
      engagements: [{ waiver_evidence_id: 'evidence-other' }],
      waiver_evidence: [{ ...signedEvidence, id: 'evidence-other', offering_id: 'another-class' }, { id: 'evidence-recent' }],
    });
    activeTemplate(TEMPLATE);
    const result = await resolveEnrolmentWaiverGate(tenant as never, input);
    expect(result).toMatchObject({ required: true, alreadySigned: true, evidenceId: 'evidence-recent' });
  });

  it('asks for a signature when nothing is signed yet', async () => {
    database({
      offerings: [{ waiver_required: true }],
      people: [{ name: 'Student', date_of_birth: '2015-01-01' }],
      engagements: [{ waiver_evidence_id: null }],
    });
    activeTemplate(TEMPLATE);
    const result = await resolveEnrolmentWaiverGate(tenant as never, input);
    expect(result).toMatchObject({ required: true, alreadySigned: false, evidenceId: null });
  });
});
