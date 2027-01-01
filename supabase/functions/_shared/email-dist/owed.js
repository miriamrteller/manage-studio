/* @ts-self-types="./owed.d.ts" */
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
import { studioDate } from './studioTime.js';
import { isCollectable } from './jobPaymentRequestState.js';
import { matchesSearch } from './nameSearch.js';
/** Enrolments whose months still count (a cancelled one is settled on its own page). */
const COUNTED_STATUSES = new Set(['active', 'pending_waiver', 'pending_payment', 'paused']);
/**
 * When a payment due started being owed: the earlier of when it was asked for and when it fell
 * due. Never the last time it was sent: that moves with every reminder (bug 24 Dec 2026: a balance
 * due on 20 Dec showed "since 24 Dec" after one reminder, so "Oldest first" sorted it wrongly).
 */
export function requestOwedSince(r) {
    const asked = studioDate(new Date(r.created_at));
    return r.due_date && r.due_date.slice(0, 10) < asked ? r.due_date.slice(0, 10) : r.created_at;
}
/** Every item owed. Items worth nothing are left out. */
export function owedItemsFrom(input) {
    const items = [];
    for (const r of input.requests) {
        if (!isCollectable(r.status) || !r.engagement || r.amount_minor <= 0)
            continue;
        const forWhat = r.class_card_id
            ? 'class_card'
            : r.shop_order_id
                ? 'shop_order'
                : input.photoOrderRequests.has(r.id)
                    ? 'photo_order'
                    : 'other';
        // The hidden pay-through record's name ("Shop") is never shown: the label says what it is for.
        const offeringName = r.engagement.offering?.offering_type === 'shop' ? null : r.engagement.offering?.name?.trim() || null;
        items.push({
            key: `job:${r.id}`,
            kind: 'request',
            personId: r.engagement.person_id,
            personName: r.engagement.person?.name ?? '',
            name: r.label,
            forWhat,
            // A project payment ("Deposit") is clearer with its package; shop lines name themselves.
            context: forWhat === 'other' && offeringName && offeringName !== r.label ? offeringName : null,
            amountMinor: r.amount_minor,
            currency: r.currency ?? input.defaultCurrency,
            since: requestOwedSince(r),
            dueDate: r.due_date,
            requestId: r.id,
            engagementId: r.engagement.id,
            publicToken: r.public_token,
            proofSent: input.proofs.has(r.id),
            restOf: Boolean(r.rest_of_request_id),
        });
    }
    for (const e of input.engagements) {
        const name = e.offering?.name ?? '';
        const currency = e.offering?.currency ?? input.defaultCurrency;
        const base = {
            personId: e.person_id,
            personName: e.person?.name ?? '',
            name,
            forWhat: null,
            context: null,
            currency,
            dueDate: null,
            requestId: null,
            engagementId: e.id,
            publicToken: null,
            proofSent: input.proofs.has(e.id),
        };
        if (e.owed_minor <= 0)
            continue;
        if (e.status === 'pending_payment' && !input.engagementsWithRequests.has(e.id)) {
            items.push({ ...base, key: `first:${e.id}`, kind: 'class_place', amountMinor: e.owed_minor, since: e.created_at });
        }
        else if (e.status === 'active' && e.failing) {
            items.push({
                ...base,
                key: `monthly:${e.id}`,
                kind: 'monthly_failed',
                amountMinor: e.owed_minor,
                // Bug 24 Dec 2026: the last attempt moved on each retry. The first failure never moves;
                // when it is not known (older failures), no date rather than a guessed one.
                since: e.first_failed_at ?? '',
            });
        }
    }
    for (const b of input.balances ?? []) {
        const e = b.engagement;
        if (!e || b.left_minor <= 0 || !COUNTED_STATUSES.has(e.status))
            continue;
        items.push({
            key: `part:${b.engagement_id}:${b.period}`,
            kind: 'month_part',
            personId: e.person_id,
            personName: e.person?.name ?? '',
            name: e.offering?.name ?? '',
            forWhat: null,
            context: null,
            amountMinor: b.left_minor,
            currency: e.offering?.currency ?? input.defaultCurrency,
            since: b.first_paid_at ?? '',
            dueDate: null,
            requestId: null,
            engagementId: b.engagement_id,
            publicToken: null,
            proofSent: input.proofs.has(b.engagement_id),
            period: b.period,
            dueMinor: b.due_minor,
            paidMinor: b.paid_minor,
        });
    }
    for (const m of input.openMonths ?? []) {
        const amountMinor = m.amounts.reduce((sum, a) => sum + a, 0);
        if (m.months.length === 0 || amountMinor <= 0)
            continue;
        items.push({
            key: `monthly:${m.engagement_id}`,
            kind: 'month_open',
            personId: m.person_id,
            personName: m.person_name,
            name: m.class_name,
            forWhat: null,
            context: null,
            amountMinor,
            currency: m.currency ?? input.defaultCurrency,
            since: `${m.months[0]}-01`,
            dueDate: null,
            requestId: null,
            engagementId: m.engagement_id,
            publicToken: null,
            proofSent: false,
            period: m.months[0],
            periods: m.months,
            oldestMinor: m.amounts[0],
            remindedOn: m.reminded_on,
            remindOn: m.remind_on,
        });
    }
    return items;
}
/** Pure: items grouped by client, oldest debt first (ties: biggest first), items oldest first. */
export function groupOwedByClient(items) {
    const byPerson = new Map();
    for (const item of items) {
        const client = byPerson.get(item.personId) ?? {
            personId: item.personId,
            personName: item.personName,
            totalMinor: 0,
            currency: item.currency,
            since: item.since,
            items: [],
        };
        client.totalMinor += item.amountMinor;
        client.items.push(item);
        // An item with no known date ('') never hides the client's oldest known date.
        if (item.since && (!client.since || item.since < client.since))
            client.since = item.since;
        byPerson.set(item.personId, client);
    }
    const clients = [...byPerson.values()];
    for (const c of clients)
        c.items.sort((a, b) => a.since.localeCompare(b.since));
    return clients.sort((a, b) => a.since.localeCompare(b.since) || b.totalMinor - a.totalMinor);
}
/** Pure: the clients to show for a search and a sort. */
export function filterOwedClients(clients, search, sort) {
    const list = clients.filter((c) => matchesSearch(search, [c.personName]));
    if (sort === 'biggest')
        list.sort((a, b) => b.totalMinor - a.totalMinor);
    else if (sort === 'name')
        list.sort((a, b) => a.personName.localeCompare(b.personName));
    else
        list.sort((a, b) => a.since.localeCompare(b.since) || b.totalMinor - a.totalMinor);
    return list;
}
/** Pure: the total of a list of clients (all in the studio's currency). */
export function owedTotalMinor(clients) {
    return clients.reduce((sum, c) => sum + c.totalMinor, 0);
}
