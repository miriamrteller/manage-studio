import { engagementDiscountFromRow, pickMonthAmount, savedEnrolmentFirstPayment } from '@shared/classCharge';

/**
 * What clients owe the studio (owner, 16 Dec 2026: "a clear and thoughtful place"). One list
 * for Finance > Owed to you, the Owes box on a client's page and Home's money line, so the
 * three always agree.
 *
 * Owed means:
 * - a payment request not yet paid (project payments, bookings, photo orders, shop orders,
 *   class cards): status pending or sent;
 * - a class place waiting for its first payment (pending_payment, with no payment request);
 * - a monthly payment that failed (billing_status past_due);
 * - what is left of a month (or of the term) paid in parts (owner, 17 Dec 2026).
 */
export type OwedKind = 'request' | 'class_place' | 'monthly_failed' | 'month_part';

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
  /** Paid in parts: the month (YYYY-MM, or 'term'), what it cost and what is in so far. */
  period?: string | null;
  dueMinor?: number | null;
  paidMinor?: number | null;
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
  engagement: {
    id: string;
    person_id: string;
    person: { name: string | null } | null;
    offering: { name: string | null } | null;
  } | null;
}

interface BillingScheduleRow {
  last_attempt_at: string | null;
  amount_minor?: number | null;
}

export interface OwedEngagementRow {
  id: string;
  person_id: string;
  status: string;
  billing_status: string | null;
  created_at: string;
  updated_at: string | null;
  term_price?: unknown;
  own_monthly_minor?: number | null;
  discount_minor?: number | null;
  first_discount_minor?: number | null;
  discount_lines?: Array<{ kind: string; amount_minor: number }> | null;
  person: { name: string | null } | null;
  offering: { name: string | null; price_minor: number | null; currency: string | null } | null;
  billing_schedule?: BillingScheduleRow | BillingScheduleRow[] | null;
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
}

/** Enrolments whose months still count (a cancelled one is settled on its own page). */
const COUNTED_STATUSES = new Set(['active', 'pending_waiver', 'pending_payment', 'paused']);

const OPEN_REQUEST = new Set(['pending', 'sent']);

function billingSchedule(row: OwedEngagementRow): BillingScheduleRow | null {
  const schedule = row.billing_schedule;
  return (Array.isArray(schedule) ? schedule[0] : schedule) ?? null;
}

/** Pure: every item owed, from the rows the hook loads. Items worth nothing are left out. */
export function owedItemsFrom(input: OwedInputs): OwedItem[] {
  const items: OwedItem[] = [];
  for (const r of input.requests) {
    if (!OPEN_REQUEST.has(r.status) || !r.engagement || r.amount_minor <= 0) continue;
    const forWhat: OwedFor = r.class_card_id
      ? 'class_card'
      : r.shop_order_id
        ? 'shop_order'
        : input.photoOrderRequests.has(r.id)
          ? 'photo_order'
          : 'other';
    const offeringName = r.engagement.offering?.name?.trim() || null;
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
      since: r.sent_at ?? r.created_at,
      dueDate: r.due_date,
      requestId: r.id,
      engagementId: r.engagement.id,
      publicToken: r.public_token,
      proofSent: input.proofs.has(r.id),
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
    if (e.status === 'pending_payment' && !input.engagementsWithRequests.has(e.id)) {
      const classPriceMinor = e.offering?.price_minor;
      if (classPriceMinor == null) continue;
      const amount = savedEnrolmentFirstPayment(e, classPriceMinor).amountMinor;
      if (amount <= 0) continue;
      items.push({ ...base, key: `first:${e.id}`, kind: 'class_place', amountMinor: amount, since: e.created_at });
    } else if (e.status === 'active' && e.billing_status === 'past_due') {
      const amount = pickMonthAmount({
        classPriceMinor: e.offering?.price_minor ?? 0,
        studentAmountMinor: billingSchedule(e)?.amount_minor,
        classDiscountMinor: engagementDiscountFromRow(e).discountMinor,
      }).amountMinor;
      if (amount <= 0) continue;
      items.push({
        ...base,
        key: `monthly:${e.id}`,
        kind: 'monthly_failed',
        amountMinor: amount,
        since: billingSchedule(e)?.last_attempt_at ?? e.updated_at ?? e.created_at,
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
    if (item.since < client.since) client.since = item.since;
    byPerson.set(item.personId, client);
  }
  const clients = [...byPerson.values()];
  for (const c of clients) c.items.sort((a, b) => a.since.localeCompare(b.since));
  return clients.sort((a, b) => a.since.localeCompare(b.since) || b.totalMinor - a.totalMinor);
}

export type OwedSort = 'oldest' | 'biggest' | 'name';

/** Pure: the clients to show for a search and a sort. */
export function filterOwedClients(clients: OwedClient[], search: string, sort: OwedSort): OwedClient[] {
  const q = search.trim().toLocaleLowerCase();
  const list = q ? clients.filter((c) => c.personName.toLocaleLowerCase().includes(q)) : [...clients];
  if (sort === 'biggest') list.sort((a, b) => b.totalMinor - a.totalMinor);
  else if (sort === 'name') list.sort((a, b) => a.personName.localeCompare(b.personName));
  else list.sort((a, b) => a.since.localeCompare(b.since) || b.totalMinor - a.totalMinor);
  return list;
}

/** Pure: the total of a list of clients (all in the studio's currency). */
export function owedTotalMinor(clients: OwedClient[]): number {
  return clients.reduce((sum, c) => sum + c.totalMinor, 0);
}
