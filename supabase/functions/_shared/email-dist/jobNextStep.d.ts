/** Where a client goes after signing a job contract (the job-next-step function's answer). */
export type JobNextStep = {
    next: 'pay_deposit';
    payPath: string;
    amountMinor: number;
    currency: string;
} | {
    next: 'portal';
    portalPath: string;
};
//# sourceMappingURL=jobNextStep.d.ts.map