/**
 * What one studio's Takbull account costs OpalSwift, before VAT, in agorot. For HQ's screens only:
 * studios are told that OpalSwift pays, never how much, so Ask OpalSwift's index leaves this file
 * out (scripts/build-code-index.mjs). What the studio itself pays is CARD_FEE_PERCENT
 * (cardOnboarding.ts).
 */
export declare const CARD_ACCOUNT_COSTS: {
    readonly openingAgorot: 10000;
    readonly monthlyAgorot: 2000;
    readonly savedCardsMonthlyAgorot: 1000;
};
/** The costs with VAT, in agorot: what the platform owner actually pays. */
export declare function cardAccountCostsWithVat(vatRatePercent: number): {
    openingAgorot: number;
    monthlyAgorot: number;
    monthlyWithSavedCardsAgorot: number;
};
//# sourceMappingURL=cardAccountCosts.d.ts.map