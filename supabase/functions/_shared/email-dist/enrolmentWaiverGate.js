/* @ts-self-types="./enrolmentWaiverGate.d.ts" */
const MINOR_AGE_MS = 18 * 365.25 * 24 * 60 * 60 * 1000;
function isMinorDateOfBirth(dateOfBirth) {
    if (!dateOfBirth)
        return false;
    return new Date(dateOfBirth) > new Date(Date.now() - MINOR_AGE_MS);
}
export function resolveEnrolmentWaiverGateFromRows(input) {
    const student = {
        isMinorStudent: isMinorDateOfBirth(input.personDateOfBirth),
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
