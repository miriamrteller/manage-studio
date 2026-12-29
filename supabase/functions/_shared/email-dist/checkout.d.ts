/**
 * Class checkout (prepare-enrolment-checkout): what the app sends and what the server answers.
 * The app and the Edge Functions both use these.
 */
import type { ClassDiscountLine } from './classCharge.js';
import type { PayPlan, TermPrice } from './termPricing.js';
import type { Language } from './i18n/languages.js';
export type CheckoutBootstrapPhase = 'load' | 'pay';
export type PrepareEnrolmentCheckoutBody = {
    phase: CheckoutBootstrapPhase;
    mode: 'existing_engagement';
    engagement_id: string;
    offering_id?: string;
    enrolment_token?: string;
    /** Term-priced class: monthly payments or the whole term up front. */
    pay_plan?: PayPlan;
    /** The language the page is read in: the studio's own words are shown in it. */
    language?: Language;
} | {
    phase: 'pay';
    mode: 'create_engagement';
    person_id: string;
    offering_id: string;
    season_id: string;
    waiver_evidence_id?: string;
    age_override_confirmed?: boolean;
    age_override_reason?: string | null;
    pay_plan?: PayPlan;
};
/** Term-priced class: the calculation shown to the family and the plan picked so far. */
export interface TermPriceView extends TermPrice {
    plan: PayPlan;
}
export interface CheckoutChargePayload {
    clientSecret: string | null;
    paymentIntentId: string | null;
    publishableKey: string | null;
    amountMinor: number | null;
    currency: string | null;
    paymentProvider: string | null;
    mockCompleted: boolean;
    mockPending: boolean;
    alreadyPaid: boolean;
    pageUrl: string | null;
    pendingWebhook: boolean;
    /** Class price before the automatic class discount; set only when there is a discount. */
    listAmountMinor?: number | null;
    /** The automatic class discounts behind amountMinor. */
    discounts?: ClassDiscountLine[];
    /** The studio has coupon codes for classes: checkout offers a box to type one. */
    couponsOffered?: boolean;
    /** Nothing to pay (a free code, or a free package): the page offers "Confirm" in place of a card. */
    freeToConfirm?: boolean;
    /** A booking paid by deposit: what is left after this payment, due on the day of the booking. */
    laterMinor?: number;
    /** From offering — drives "/ month" on checkout UI. */
    billingMode?: string | null;
    billingInterval?: string | null;
    /** paymentProvider 'offline' only: the studio's "pay at the studio" text, if written. */
    offlineInstructions?: string | null;
    /**
     * Set with paymentProvider 'offline' when the studio chose online payment but has not
     * connected it yet: parents see "the studio hasn't set up online payment yet", not an error.
     */
    onlinePaymentNotSetUp?: boolean;
}
export interface AppointmentCalendarDetails {
    startsAt: string;
    endsAt: string;
    serviceName: string;
    location: string | null;
    schoolName: string;
    /** Where the video call is. Only once the booking is confirmed. */
    videoLink?: string | null;
    /** It is a video call (known before paying, without the link). */
    isVideo?: boolean;
    /** What the client picked when booking, in their language. */
    answer?: {
        question: string;
        answer: string;
    } | null;
    /** What the studio asks them to have ready. Only once the booking is confirmed. */
    prepare?: string | null;
    /** The last moment the client can move or cancel online; null = they can't. */
    changeUntil?: string | null;
    /** Cancelling before changeUntil gives the money back by itself. */
    refundOnCancel?: boolean;
    /** The time is let go at this moment if it isn't paid; null = it is kept. */
    heldUntil?: string | null;
}
export interface EnrolmentCompletionContext {
    engagementId: string;
    personId: string;
    offeringId: string;
    tenantId: string;
    status: string;
    alreadyComplete: boolean;
    studentName: string;
    className: string;
    waiverRequired: boolean;
    waiverAlreadySigned: boolean;
    waiverEvidenceId: string | null;
    template: Record<string, unknown> | null;
    isMinorStudent: boolean;
    amountMinor: number;
    /** Class price before the automatic class discount; set only when there is a discount. */
    listAmountMinor?: number | null;
    /** The automatic class discounts behind amountMinor (sibling, extra class, early bird). */
    discounts?: ClassDiscountLine[];
    currency: string;
    billingMode?: string | null;
    billingInterval?: string | null;
    /** Set when this engagement is an appointment booking (booked_starts_at). */
    appointment?: AppointmentCalendarDetails | null;
    /** Term-priced class: the calculation and the plan picked so far. */
    termPrice?: TermPriceView | null;
    /**
     * A booking paid by deposit: amountMinor is the deposit, and this is the rest, due on the
     * day of the booking (studio date, YYYY-MM-DD).
     */
    later?: {
        amountMinor: number;
        dueDate: string;
    } | null;
    /**
     * The latest settled payment for this enrolment or booking (amount and when), so a page opened
     * after paying says "Payment successful, paid on …". Null when nothing has been paid by card
     * or recorded (e.g. a free class, or one the studio confirmed without a payment).
     */
    paid?: {
        amountMinor: number;
        currency: string;
        paidAt: string | null;
    } | null;
}
export type BootstrapBlockReason = 'waiver_required' | 'not_payable' | 'already_complete' | 'pending_waiver';
export interface PrepareEnrolmentCheckoutResponse {
    context: EnrolmentCompletionContext;
    charge: CheckoutChargePayload | null;
    blockReason?: BootstrapBlockReason;
}
/** Map bootstrap charge to CheckoutIntentState fields used by payment shells. */
export declare function chargeToCheckoutIntent(charge: CheckoutChargePayload): {
    clientSecret: string | null;
    publishableKey: string | null;
    paymentProvider: string | null;
    mockCompleted: boolean;
    mockPending: boolean;
    amountMinor: number | null;
    currency: string | null;
    mockPaymentRef: string | null;
    pageUrl: string | null;
    pendingWebhook: boolean;
    billingMode: string | null;
    billingInterval: string | null;
    offlineInstructions: string | null;
    onlinePaymentNotSetUp: boolean;
};
/** The answer to a coupon code typed at checkout. */
export type ClassCouponResult = {
    ok: true;
    amountMinor: number;
    firstOnly: boolean;
} | {
    ok: false;
    reason: 'not_found' | 'expired' | 'used_up' | 'at_maximum' | 'not_payable' | 'not_class' | 'bookings_only' | 'other_email' | 'error';
};
//# sourceMappingURL=checkout.d.ts.map