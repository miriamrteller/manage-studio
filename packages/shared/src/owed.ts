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
    person: { name: string | null } | null;
    /** offering_type 'shop' is the hidden pay-through record (shop orders, Ask for a payment). */
    offering: { name: string | null; offering_type?: string | null } | null;
  } | null;
}

export interface OwedEngagementRow {
  id: string;
  person_id: string;
  status: string;
  billing_status: string | null;
  created_at: string;
  updated_at: string | null;
  person: { name: string | null } | null;
  offering: { name: string | null; currency: string | null } | null;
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
    person: { name: string | null } | null;
    offering: { name: string | null; currency: string | null } | null;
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

/** Enrolments whose months still count (a cancelled one is settled on its own page). */
const COUNTED_STATUSES = new Set(['active', 'pending_waiver', 'pending_payment', 'paused']);

/**
 * When a payment due started being owed: the earlier of when it was asked for and when it fell
 * due. Never the last time it was sent: that moves with every reminder (bug 24 Dec 2026: a balance
 * due on 20 Dec showed "since 24 Dec" after one reminder, so "Oldest first" sorted it wrongly).
 */
export function requestOwedSince(r: Pick<OwedRequestRow, 'due_date' | 'created_at'>): string {
  const asked = studioDate(new Date(r.created_at));
  return r.due_date && r.due_date.slice(0, 10) < asked ? r.due_date.slice(0, 10) : r.created_at;
}

/** Every item owed. Items worth nothing are left out. */
export function owedItemsFrom(input: OwedInputs): OwedItem[] {
  const items: OwedItem[] = [];
  for (const r of input.requests) {
    if (!isCollectable(r.status) || !r.engagement || r.amount_minor <= 0) continue;
    const forWhat: OwedFor = r.class_card_id
      ? 'class_card'
      : r.shop_order_id
        ? 'shop_order'
        : input.photoOrderRequests.has(r.id)
          ? 'photo_order'
          : 'other';
    // The hidden pay-through record's name ("Shop") is never shown: the label says what it is for.
    const offeringName =
      r.engagement.offering?.offering_type === 'shop' ? null : r.engagement.offering?.name?.trim() || null;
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
    if (e.owed_minor <= 0) continue;
    if (e.status === 'pending_payment' && !input.engagementsWithRequests.has(e.id)) {
      items.push({ ...base, key: `first:${e.id}`, kind: 'class_place', amountMinor: e.owed_minor, since: e.created_at });
    } else if (e.status === 'active' && e.failing) {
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
    if (!e || b.left_minor <= 0 || !COUNTED_STATUSES.has(e.status)) continue;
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
    if (m.months.length === 0 || amountMinor <= 0) continue;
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
export function groupOwedByClient(items: OwedItem[]): OwedClient[] {
  const byPerson = new Map<string, OwedClient>();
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
    if (item.since && (!client.since || item.since < client.since)) client.since = item.since;
    byPerson.set(item.personId, client);
  }
  const clients = [...byPerson.values()];
  for (const c of clients) c.items.sort((a, b) => a.since.localeCompare(b.since));
  return clients.sort((a, b) => a.since.localeCompare(b.since) || b.totalMinor - a.totalMinor);
}

export type OwedSort = 'oldest' | 'biggest' | 'name';

/** Pure: the clients to show for a search and a sort. */
export function filterOwedClients(clients: OwedClient[], search: string, sort: OwedSort): OwedClient[] {
  const list = clients.filter((c) => matchesSearch(search, [c.personName]));
  if (sort === 'biggest') list.sort((a, b) => b.totalMinor - a.totalMinor);
  else if (sort === 'name') list.sort((a, b) => a.personName.localeCompare(b.personName));
  else list.sort((a, b) => a.since.localeCompare(b.since) || b.totalMinor - a.totalMinor);
  return list;
}

/** Pure: the total of a list of clients (all in the studio's currency). */
export function owedTotalMinor(clients: OwedClient[]): number {
  return clients.reduce((sum, c) => sum + c.totalMinor, 0);
}
