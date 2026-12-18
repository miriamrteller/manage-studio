import { isMinor } from './age.js';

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

export function resolveEnrolmentWaiverGateFromRows<Template>(
  input: EnrolmentWaiverGateInput<Template>,
): EnrolmentWaiverGateResult<Template> {
  const student = {
    isMinorStudent: input.personDateOfBirth ? isMinor(input.personDateOfBirth) : false,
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
