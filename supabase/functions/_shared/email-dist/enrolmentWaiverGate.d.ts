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
export declare function resolveEnrolmentWaiverGateFromRows<Template>(input: EnrolmentWaiverGateInput<Template>): EnrolmentWaiverGateResult<Template>;
//# sourceMappingURL=enrolmentWaiverGate.d.ts.map