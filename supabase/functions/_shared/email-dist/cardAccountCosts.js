/* @ts-self-types="./cardAccountCosts.d.ts" */
/**
 * What one studio's Takbull account costs OpalSwift, before VAT, in agorot. For HQ's screens only:
 * studios are told that OpalSwift pays, never how much, so Ask OpalSwift's index leaves this file
 * out (scripts/build-code-index.mjs). What the studio itself pays is CARD_FEE_PERCENT
 * (cardOnboarding.ts).
 */
export const CARD_ACCOUNT_COSTS = {
    openingAgorot: 10000,
    monthlyAgorot: 2000,
    savedCardsMonthlyAgorot: 1000,
};
/** The costs with VAT, in agorot: what the platform owner actually pays. */
export function cardAccountCostsWithVat(vatRatePercent) {
    const withVat = (agorot) => Math.round(agorot * (1 + vatRatePercent / 100));
    return {
        openingAgorot: withVat(CARD_ACCOUNT_COSTS.openingAgorot),
        monthlyAgorot: withVat(CARD_ACCOUNT_COSTS.monthlyAgorot),
        monthlyWithSavedCardsAgorot: withVat(CARD_ACCOUNT_COSTS.monthlyAgorot + CARD_ACCOUNT_COSTS.savedCardsMonthlyAgorot),
    };
}
