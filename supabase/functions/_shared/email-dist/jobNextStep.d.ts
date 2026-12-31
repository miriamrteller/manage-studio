/** Where a client goes after signing a job contract (the job-next-step function's answer). */
export type JobNextStep = {
    next: 'pay_deposit';
    payPath: string;
    amountMinor: number;
    currency: string;
}
/** signInPath: "/signin#t=…", the client's own sign-in, made after signing (#1317). */
 | {
    next: 'portal';
    portalPath: string;
    signInPath?: string;
};
//# sourceMappingURL=jobNextStep.d.ts.map