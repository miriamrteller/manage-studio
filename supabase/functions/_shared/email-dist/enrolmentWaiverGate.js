/* @ts-self-types="./enrolmentWaiverGate.d.ts" */
import { isMinor } from './age.js';
export function resolveEnrolmentWaiverGateFromRows(input) {
    const student = {
        isMinorStudent: input.personDateOfBirth ? isMinor(input.personDateOfBirth) : false,
        studentName: input.personName,
    };
    if (!input.offeringWaiverRequired || !input.template) {
        return { required: false, alreadySigned: false, evidenceId: null, template: null, ...student };
    }
    const signedEvidenceId = (input.evidenceValidForEnrolment ? input.engagementEvidenceId : null) ?? input.recentSignedEvidenceId;
    return {
        required: true,
        alreadySigned: signedEvidenceId !== null,
        evidenceId: signedEvidenceId,
        template: input.template,
        ...student,
    };
}
