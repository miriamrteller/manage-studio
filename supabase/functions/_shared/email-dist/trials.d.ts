export type TrialState = 'enrolled' | 'tried' | 'booked' | 'sent' | 'waitlisted' | 'available' | 'full' | 'no_date';
export interface ClassTrialStatus {
    offeringId: string;
    state: TrialState;
    /** The booked, sent or offered day (booked, sent, waitlisted, available, full). */
    date: string | null;
    startTime: string | null;
    endTime: string | null;
    /** Places left on that day (available / full), null when the class has no limit. */
    placesLeft: number | null;
    /** The lead_trials row (booked, sent, waitlisted). */
    trialId: string | null;
}
export interface LeadTrialSummary {
    classes: ClassTrialStatus[];
    /** The classes the lead asked about, to tick first. */
    interested: string[];
    /**
     * Owner, 2 Dec 2026: no trial button for a girl already enrolled or who
     * already had a trial. False when every class she asked about is enrolled
     * or tried (or, if she asked about none, when none is left to try).
     */
    canSend: boolean;
}
//# sourceMappingURL=trials.d.ts.map