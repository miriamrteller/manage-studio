/* @ts-self-types="./checkout.d.ts" */
/** Map bootstrap charge to CheckoutIntentState fields used by payment shells. */
export function chargeToCheckoutIntent(charge) {
    return {
        clientSecret: charge.clientSecret,
        publishableKey: charge.publishableKey,
        paymentProvider: charge.paymentProvider,
        mockCompleted: charge.mockCompleted,
        mockPending: charge.mockPending,
        amountMinor: charge.amountMinor,
        currency: charge.currency,
        mockPaymentRef: charge.paymentIntentId,
        pageUrl: charge.pageUrl,
        pendingWebhook: charge.pendingWebhook,
        billingMode: charge.billingMode ?? null,
        billingInterval: charge.billingInterval ?? null,
        offlineInstructions: charge.offlineInstructions ?? null,
        onlinePaymentNotSetUp: charge.onlinePaymentNotSetUp ?? false,
    };
}
