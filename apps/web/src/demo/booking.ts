/**
 * Online booking in the browser, for the Appointments example studio: free times,
 * holding a time while the client fills in their details, and the booking that then
 * waits for payment. Each handler follows the server it stands in for (named on it).
 */
import { bookingAnswerAt } from '@shared/bookingTexts';
import { filterHolidayDates } from '@shared/lib/holidays';
import { addStudioDays, studioDate, studioDayStart } from '@shared/studioTime';
import { DemoRpcError, insertRow, type DemoContext, type FunctionHandler, type Row, type RpcHandler } from './fakeSupabase';
import { ensureBillingAccount } from './dance';

const ACTIVE = new Set(['pending_payment', 'active', 'pending_waiver']);
const MAX_RANGE_DAYS = 62;

function rows(ctx: DemoContext, table: string): Row[] {
  ctx.db[table] ??= [];
  return ctx.db[table];
}

function tenantBySubdomain(ctx: DemoContext, subdomain: unknown): Row | undefined {
  const sub = String(subdomain ?? '').trim();
  return rows(ctx, 'tenants').find((t) => t.subdomain === sub);
}

function settingsFor(ctx: DemoContext, tenantId: unknown): Row | undefined {
  return rows(ctx, 'tenant_scheduling_settings').find((s) => s.tenant_id === tenantId);
}

const overlaps = (aStart: unknown, aEnd: unknown, bStart: unknown, bEnd: unknown) =>
  Date.parse(String(aStart)) < Date.parse(String(bEnd)) && Date.parse(String(aEnd)) > Date.parse(String(bStart));

/**
 * Is this time taken by a live hold, a booking or a blocked time? `padMins`: how far each booking
 * and hold reaches on either side (keep_next_free, 20270101075500_keep_next_times_free.sql).
 */
function taken(ctx: DemoContext, tenantId: unknown, startsAt: string, endsAt: string, now: number, padMins = 0): boolean {
  const pad = padMins * 60_000;
  const from = new Date(Date.parse(startsAt) - pad).toISOString();
  const to = new Date(Date.parse(endsAt) + pad).toISOString();
  return (
    rows(ctx, 'scheduling_holds').some(
      (h) => h.tenant_id === tenantId && !h.released_at && Date.parse(String(h.expires_at)) > now && overlaps(h.starts_at, h.ends_at, from, to),
    ) ||
    rows(ctx, 'engagements').some(
      (e) => e.tenant_id === tenantId && e.booked_starts_at && ACTIVE.has(String(e.status)) && overlaps(e.booked_starts_at, e.booked_ends_at, from, to),
    ) ||
    rows(ctx, 'scheduling_blocks').some((b) => b.tenant_id === tenantId && overlaps(b.start_time, b.end_time, startsAt, endsAt))
  );
}

/** "09:30" or "09:30:00" → minutes after midnight. */
const minutes = (time: unknown) => {
  const [h, m] = String(time).split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
};

/** get_available_slots (supabase/migrations/20261111101700_default_booking_hours.sql), one studio date. */
function slotsOn(ctx: DemoContext, tenant: Row, settings: Row, offering: Row, date: string): Row[] {
  const now = Date.now();
  const duration = Number(offering.duration_mins ?? settings.slot_duration_mins);
  const step = duration + Number(settings.buffer_mins ?? 0);
  const minStart = now + Number(settings.advance_notice_hrs ?? 0) * 3_600_000;
  const today = studioDate();
  if (date < today || date > addStudioDays(today, Number(settings.booking_window_days ?? 30))) return [];
  // The studio's first and last bookable day.
  if (settings.bookable_from && date < String(settings.bookable_from)) return [];
  if (settings.bookable_until && date > String(settings.bookable_until)) return [];

  if (settings.max_per_day != null) {
    const onDay = (iso: unknown) => studioDate(new Date(String(iso))) === date;
    const count =
      rows(ctx, 'engagements').filter((e) => e.tenant_id === tenant.id && e.booked_starts_at && ACTIVE.has(String(e.status)) && onDay(e.booked_starts_at)).length +
      rows(ctx, 'scheduling_holds').filter((h) => h.tenant_id === tenant.id && !h.released_at && !h.engagement_id && Date.parse(String(h.expires_at)) > now && onDay(h.starts_at)).length;
    if (count >= Number(settings.max_per_day)) return [];
  }

  const dow = new Date(`${date}T12:00:00Z`).getUTCDay();
  const own = rows(ctx, 'tenant_scheduling_hours').filter((h) => h.tenant_id === tenant.id && h.is_active === true);
  const hours = own.length
    ? own.filter((h) => Number(h.day_of_week) === dow)
    : dow <= 4
      ? [{ start_time: '09:00', end_time: '18:00' }]
      : [];
  const dayStart = Date.parse(studioDayStart(date));
  const out: Row[] = [];
  for (const h of hours) {
    const last = dayStart + (minutes(h.end_time) - duration) * 60_000;
    for (let t = dayStart + minutes(h.start_time) * 60_000; t <= last; t += step * 60_000) {
      const startsAt = new Date(t).toISOString();
      const endsAt = new Date(t + duration * 60_000).toISOString();
      if (t >= minStart && !taken(ctx, tenant.id, startsAt, endsAt, now, settings.keep_next_free === true ? step : 0)) out.push({ starts_at: startsAt, ends_at: endsAt });
    }
  }
  return out;
}

function eachDate(start: string, end: string): string[] {
  const out: string[] = [];
  for (let d = start; d <= end && out.length <= MAX_RANGE_DAYS; d = addStudioDays(d, 1)) out.push(d);
  if (out.length > MAX_RANGE_DAYS) throw new DemoRpcError(`at most ${MAX_RANGE_DAYS} days`);
  return out;
}

/** Bookable offering, as create_scheduling_hold checks it (20261124143103_package_booking_options.sql). */
function bookable(ctx: DemoContext, tenantId: unknown, offeringId: unknown): Row | undefined {
  return rows(ctx, 'offerings').find(
    (o) =>
      o.id === offeringId &&
      o.tenant_id === tenantId &&
      o.offering_type === 'appointment' &&
      o.status === 'active' &&
      o.is_public === true &&
      o.online_booking !== false &&
      o.price_display !== 'on_request',
  );
}

export const bookingRpcs: Record<string, RpcHandler> = {
  /** 20261124143103_package_booking_options.sql */
  create_scheduling_hold: (args, ctx) => {
    const startsAt = String(args.p_starts_at);
    const endsAt = String(args.p_ends_at);
    if (Date.parse(endsAt) <= Date.parse(startsAt)) throw new DemoRpcError('invalid slot range');
    const tenant = tenantBySubdomain(ctx, args.p_subdomain);
    if (!tenant) throw new DemoRpcError('tenant not found');
    const settings = settingsFor(ctx, tenant.id);
    if (settings?.is_booking_enabled !== true) throw new DemoRpcError('booking not enabled');
    if (!bookable(ctx, tenant.id, args.p_offering_id)) throw new DemoRpcError('offering not bookable');
    // Only a time the booking page offers (20270101075500_keep_next_times_free.sql).
    const offering = bookable(ctx, tenant.id, args.p_offering_id) as Row;
    const offered = slotsOn(ctx, tenant, settings, offering, studioDate(new Date(startsAt))).some(
      (slot) => Date.parse(String(slot.starts_at)) === Date.parse(startsAt) && Date.parse(String(slot.ends_at)) === Date.parse(endsAt),
    );
    if (!offered) throw new DemoRpcError('slot no longer available');
    const expiresAt = new Date(Date.now() + Number(settings.hold_expiry_mins ?? 15) * 60_000).toISOString();
    const hold = {
      id: ctx.uuid(), tenant_id: tenant.id, offering_id: args.p_offering_id, starts_at: startsAt, ends_at: endsAt,
      expires_at: expiresAt, released_at: null, engagement_id: null,
      client_name: args.p_client_name, client_email: args.p_client_email, client_phone: args.p_client_phone ?? null,
      created_at: ctx.now(),
    };
    rows(ctx, 'scheduling_holds').push(hold);
    return [{ hold_id: hold.id, expires_at: expiresAt }];
  },

  release_scheduling_hold: (args, ctx) => {
    const hold = rows(ctx, 'scheduling_holds').find((h) => h.id === args.p_hold_id && !h.engagement_id);
    if (hold && !hold.released_at) hold.released_at = ctx.now();
    return null;
  },
};

export const bookingFunctions: Record<string, FunctionHandler> = {
  /** functions/get-available-slots: holidays dropped, then the studio's own free times (no Google Calendar here). */
  'get-available-slots': (body, ctx) => {
    if (!body.subdomain || !body.offering_id) throw new DemoRpcError('subdomain and offering_id are required');
    let dates = body.date ? [String(body.date)] : body.start_date && body.end_date ? eachDate(String(body.start_date), String(body.end_date)) : null;
    if (!dates) throw new DemoRpcError('date, or start_date and end_date, are required');
    const overrides = rows(ctx, 'offering_sessions').filter((s) => s.offering_id === body.offering_id).map((s) => String(s.session_date).slice(0, 10));
    dates = filterHolidayDates(dates, overrides);
    const tenant = tenantBySubdomain(ctx, body.subdomain);
    const settings = tenant ? settingsFor(ctx, tenant.id) : undefined;
    if (!tenant || settings?.is_booking_enabled !== true) return { slots: [] };
    const offering = rows(ctx, 'offerings').find((o) => o.id === body.offering_id && o.tenant_id === tenant.id && o.offering_type === 'appointment' && o.status === 'active');
    if (!offering) return { slots: [] };
    const slots = dates.flatMap((d) => slotsOn(ctx, tenant, settings, offering, d));
    slots.sort((a, b) => String(a.starts_at).localeCompare(String(b.starts_at)));
    return { slots };
  },

  /** _shared/prepare-booking-checkout.ts: the held time becomes a booking waiting for payment. */
  'prepare-booking-checkout': (body, ctx) => {
    const tenant = tenantBySubdomain(ctx, body.subdomain);
    if (!tenant) throw new DemoRpcError('Tenant not found');
    const email = String(body.client_email ?? '').trim().toLowerCase();
    const hold = rows(ctx, 'scheduling_holds').find((h) => h.id === body.hold_id && h.tenant_id === tenant.id);
    if (!hold) throw new DemoRpcError('Hold not found');
    if (hold.released_at) throw new DemoRpcError('Hold released');
    if (Date.parse(String(hold.expires_at)) <= Date.now()) throw new DemoRpcError('Hold expired');
    if (String(hold.client_email ?? '').trim().toLowerCase() !== email) throw new DemoRpcError('Hold email mismatch');
    const token = `demo-${String(hold.id)}`;
    const redirect = (engagementId: unknown) => `/enrol/pay/${String(engagementId)}?t=${encodeURIComponent(token)}`;
    if (hold.engagement_id) {
      return { engagement_id: hold.engagement_id, hold_id: hold.id, token, redirect_path: redirect(hold.engagement_id) };
    }
    const people = rows(ctx, 'people');
    let person = people.find((p) => p.tenant_id === tenant.id && String(p.email ?? '').toLowerCase() === email);
    if (!person) {
      person = insertRow(ctx, 'people', { tenant_id: tenant.id, name: String(body.client_name ?? ''), email });
    }
    const engagement = {
      id: ctx.uuid(), tenant_id: tenant.id, person_id: person.id, offering_id: hold.offering_id, season_id: null,
      status: 'pending_payment', billing_status: null, billing_account_id: ensureBillingAccount(ctx, String(person.id)),
      booked_starts_at: hold.starts_at, booked_ends_at: hold.ends_at, scheduling_hold_id: hold.id,
      booking_answer: bookingAnswerAt(rows(ctx, 'offerings').find((o) => o.id === hold.offering_id)?.booking_texts, body.answer_index),
      payment_received_at: null, waiver_evidence_id: null, created_at: ctx.now(), updated_at: ctx.now(),
    };
    rows(ctx, 'engagements').push(engagement);
    hold.engagement_id = engagement.id;
    return { engagement_id: engagement.id, hold_id: hold.id, token, redirect_path: redirect(engagement.id) };
  },
};
