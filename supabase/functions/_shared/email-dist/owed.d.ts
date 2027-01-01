/**
 * What clients owe the studio (owner, 16 Dec 2026: "a clear and thoughtful place"). The `owed`
 * Edge Function works it out with the same charge rules as checkout and monthly billing, and
 * Finance > Owed to you, the Owes box on a client's page and Home's money line all read it.
 *
 * Owed means:
 * - a payment request not yet paid (project payments, bookings, photo orders, shop orders,
 *   class cards): status pending or sent;
 * - a class place waiting for its first payment (pending_payment, with no payment request);
 * - a monthly payment that failed (its billing schedule has a failed attempt);
 * - what is left of a month (or of the term) paid in parts (owner, 17 Dec 2026);
 * - a month's class fee the studio collects itself, from the 1st until it is recorded (owner yes,
 *   31 Dec 2026; monthlyFees.ts). One line for each class place, with every month still open.
 */
export type OwedKind = 'request' | 'class_place' | 'monthly_failed' | 'month_part' | 'month_open';
/** What a payment request is for, so the line says so in the studio's own words. */
export type OwedFor = 'class_card' | 'shop_order' | 'photo_order' | 'other';
export interface OwedItem {
    /** The key RecordAnyPaymentForm uses for the same item (job:<id>, first:<id>, monthly:<id>). */
    key: string;
    kind: OwedKind;
    personId: string;
    personName: string;
    /** What it is: the request's own label, or the class name. */
    name: string;
    /** For requests: what kind of sale it belongs to. */
    forWhat: OwedFor | null;
    /** The package, service or class it belongs to, when that adds something. */
    context: string | null;
    amountMinor: number;
    currency: string;
    /** Owed since (YYYY-MM-DD or ISO): when it was asked for, or when the charge failed. */
    since: string;
    /** Due date the studio set (requests only), else null. */
    dueDate: string | null;
    requestId: string | null;
    engagementId: string;
    publicToken: string | null;
    /** The client sent a payment screenshot that waits for the studio to confirm. */
    proofSent: boolean;
    /** The rest of a payment due that was paid in part (owner, 22 Dec 2026). */
    restOf?: boolean;
    /** Paid in parts: the month (YYYY-MM, or 'term'), what it cost and what is in so far. */
    period?: string | null;
    dueMinor?: number | null;
    paidMinor?: number | null;
    /** Months still open: each of them (YYYY-MM), and what the oldest costs (a payment pays it first). */
    periods?: string[];
    oldestMinor?: number;
    /** Months still open: the day the family was last reminded this month, and the day the next reminder goes. */
    remindedOn?: string | null;
    remindOn?: string | null;
}
/** One class place with months still open (load-owed, from collections/monthly-fees.ts). */
export interface OwedMonthsRow {
    engagement_id: string;
    person_id: string;
    person_name: string;
    class_name: string;
    currency: string | null;
    months: string[];
    amounts: number[];
    reminded_on: string | null;
    remind_on: string | null;
}
export interface OwedClient {
    personId: string;
    personName: string;
    totalMinor: number;
    currency: string;
    /** The oldest item's date: how long they have owed. */
    since: string;
    items: OwedItem[];
}
export interface OwedRequestRow {
    id: string;
    label: string;
    amount_minor: number;
    currency: string | null;
    status: string;
    due_date: string | null;
    sent_at: string | null;
    created_at: string;
    public_token: string | null;
    class_card_id: string | null;
    shop_order_id: string | null;
    /** The rest of an earlier payment due that was paid in part. */
    rest_of_request_id?: string | null;
    engagement: {
        id: string;
        person_id: string;
        person: {
            name: string | null;
        } | null;
        /** offering_type 'shop' is the hidden pay-through record (shop orders, Ask for a payment). */
        offering: {
            name: string | null;
            offering_type?: string | null;
        } | null;
    } | null;
}
export interface OwedEngagementRow {
    id: string;
    person_id: string;
    status: string;
    billing_status: string | null;
    created_at: string;
    updated_at: string | null;
    person: {
        name: string | null;
    } | null;
    offering: {
        name: string | null;
        currency: string | null;
    } | null;
    /**
     * Failed monthly payments: when the payment now failing FIRST failed (billing_schedules.first_failed_at,
     * kept through retries). Null when it is not failing. `failing` is true while a charge has failed and
     * not been paid; the date can be unknown for failures older than 24 Dec 2026.
     */
    failing: boolean;
    first_failed_at: string | null;
    /** What it owes now, worked out with the same rules as checkout and monthly billing. */
    owed_minor: number;
}
/** enrolment_month_balances: a month paid in parts, with what is left. */
export interface OwedBalanceRow {
    engagement_id: string;
    period: string;
    due_minor: number;
    paid_minor: number;
    left_minor: number;
    first_paid_at: string | null;
    engagement: {
        id: string;
        person_id: string;
        status: string;
        person: {
            name: string | null;
        } | null;
        offering: {
            name: string | null;
            currency: string | null;
        } | null;
    } | null;
}
export interface OwedInputs {
    requests: OwedRequestRow[];
    engagements: OwedEngagementRow[];
    /** Engagements that have any payment request (any status): their requests say what is owed. */
    engagementsWithRequests: ReadonlySet<string>;
    /** Payment requests that came from a photo order. */
    photoOrderRequests: ReadonlySet<string>;
    /** Request ids and engagement ids with a payment screenshot waiting to be confirmed. */
    proofs: ReadonlySet<string>;
    defaultCurrency: string;
    /** Months paid in parts (optional: older callers and tests). */
    balances?: OwedBalanceRow[];
    /** Class fees of months still open (optional: older callers and tests). */
    openMonths?: OwedMonthsRow[];
}
/**
 * When a payment due started being owed: the earlier of when it was asked for and when it fell
 * due. Never the last time it was sent: that moves with every reminder (bug 24 Dec 2026: a balance
 * due on 20 Dec showed "since 24 Dec" after one reminder, so "Oldest first" sorted it wrongly).
 */
export declare function requestOwedSince(r: Pick<OwedRequestRow, 'due_date' | 'created_at'>): string;
/** Every item owed. Items worth nothing are left out. */
export declare function owedItemsFrom(input: OwedInputs): OwedItem[];
/** Pure: items grouped by client, oldest debt first (ties: biggest first), items oldest first. */
export declare function groupOwedByClient(items: OwedItem[]): OwedClient[];
export type OwedSort = 'oldest' | 'biggest' | 'name';
/** Pure: the clients to show for a search and a sort. */
export declare function filterOwedClients(clients: OwedClient[], search: string, sort: OwedSort): OwedClient[];
/** Pure: the total of a list of clients (all in the studio's currency). */
export declare function owedTotalMinor(clients: OwedClient[]): number;
//# sourceMappingURL=owed.d.ts.map