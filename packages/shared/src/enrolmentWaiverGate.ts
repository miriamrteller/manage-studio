/** What decides whether checkout shows the waiver (health declaration) to sign. */
export interface EnrolmentWaiverGateInput<Template> {
  offeringWaiverRequired: boolean;
  personName: string | null;
  personDateOfBirth: string | null;
  engagementEvidenceId: string | null;
  evidenceValidForEnrolment: boolean;
  recentSignedEvidenceId: string | null;
  template: Template | null;
}

export interface EnrolmentWaiverGateResult<Template> {
  required: boolean;
  alreadySigned: boolean;
  evidenceId: string | null;
  template: Template | null;
  isMinorStudent: boolean;
  studentName: string | null;
}

const MINOR_AGE_MS = 18 * 365.25 * 24 * 60 * 60 * 1000;

function isMinorDateOfBirth(dateOfBirth: string | null | undefined): boolean {
  if (!dateOfBirth) return false;
  return new Date(dateOfBirth) > new Date(Date.now() - MINOR_AGE_MS);
}

export function resolveEnrolmentWaiverGateFromRows<Template>(
  input: EnrolmentWaiverGateInput<Template>,
): EnrolmentWaiverGateResult<Template> {
  const student = {
    isMinorStudent: isMinorDateOfBirth(input.personDateOfBirth),
    studentName: input.personName,
  };

  if (!input.offeringWaiverRequired || !input.template) {
    return { required: false, alreadySigned: false, evidenceId: null, template: null, ...student };
  }

  const signedEvidenceId =
    (input.evidenceValidForEnrolment ? input.engagementEvidenceId : null) ?? input.recentSignedEvidenceId;

  return {
    required: true,
    alreadySigned: signedEvidenceId !== null,
    evidenceId: signedEvidenceId,
    template: input.template,
    ...student,
  };
}
