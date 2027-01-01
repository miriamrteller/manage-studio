/**
 * Newer screens' RPCs in the browser: the timetable feed (Home "Today's classes", the Diary)
 * and the few checks every page makes, answered as a running studio would answer them.
 */
import { studioDayStart, studioDate, addStudioDays } from '@shared/studioTime';
import type { DemoContext, RpcHandler, Row } from './fakeSupabase';

function rows(ctx: DemoContext, table: string): Row[] {
  return ctx.db[table] ?? [];
}

/** "16:30" or "16:30:00" on a studio date → the instant, as get_schedule_events builds it. */
function studioInstant(date: string, time: string): string {
  const [h, m] = String(time).split(':').map(Number);
  return new Date(Date.parse(studioDayStart(date)) + ((h || 0) * 60 + (m || 0)) * 60_000).toISOString();
}

/** Same rows as the SQL function (supabase/migrations/20260608002600_scheduling.sql). */
const getScheduleEvents: RpcHandler = (args, ctx) => {
  const tenantId = args.p_tenant_id;
  const start = Date.parse(String(args.p_start));
  const end = Date.parse(String(args.p_end));
  const overlaps = (a: string, b: string) => Date.parse(a) < end && Date.parse(b) > start;
  const offerings = rows(ctx, 'offerings').filter((o) => o.tenant_id === tenantId);
  const sessions = rows(ctx, 'offering_sessions').filter((s) => s.tenant_id === tenantId);
  const events: Row[] = [];

  for (const s of sessions) {
    const o = offerings.find((x) => x.id === s.offering_id);
    const startsAt = studioInstant(String(s.session_date), String(s.start_time));
    const endsAt = studioInstant(String(s.session_date), String(s.end_time));
    if (o && overlaps(startsAt, endsAt)) {
      events.push({ id: `session-${s.id}`, event_type: 'session', title: o.name, starts_at: startsAt, ends_at: endsAt, ref_id: s.id, offering_id: o.id });
    }
  }

  const lastDay = studioDate(new Date(end));
  for (let day = studioDate(new Date(start)); day <= lastDay; day = addStudioDays(day, 1)) {
    const dow = new Date(`${day}T12:00:00Z`).getUTCDay();
    for (const o of offerings) {
      if (o.offering_type !== 'class' || o.status !== 'active' || o.day_of_week == null || Number(o.day_of_week) !== dow) continue;
      if (sessions.some((s) => s.offering_id === o.id && s.session_date === day)) continue;
      const startsAt = studioInstant(day, String(o.start_time));
      const endsAt = studioInstant(day, String(o.end_time));
      if (overlaps(startsAt, endsAt)) {
        events.push({ id: `offering-${o.id}-${day}`, event_type: 'class', title: o.name, starts_at: startsAt, ends_at: endsAt, ref_id: o.id, offering_id: o.id });
      }
    }
  }

  for (const b of rows(ctx, 'scheduling_blocks').filter((x) => x.tenant_id === tenantId)) {
    if (overlaps(String(b.start_time), String(b.end_time))) {
      events.push({ id: `block-${b.id}`, event_type: 'blocked', title: b.summary, starts_at: b.start_time, ends_at: b.end_time, ref_id: b.id, offering_id: null });
    }
  }

  const people = rows(ctx, 'people');
  for (const e of rows(ctx, 'engagements').filter((x) => x.tenant_id === tenantId && x.booked_starts_at)) {
    if (!['pending_payment', 'active', 'pending_waiver'].includes(String(e.status))) continue;
    const o = offerings.find((x) => x.id === e.offering_id);
    const p = people.find((x) => x.id === e.person_id);
    if (o && p && overlaps(String(e.booked_starts_at), String(e.booked_ends_at))) {
      events.push({ id: `appt-${e.id}`, event_type: 'appointment', title: `${o.name} — ${p.name}`, starts_at: e.booked_starts_at, ends_at: e.booked_ends_at, ref_id: e.id, offering_id: o.id });
    }
  }
  return events;
};

export const scheduleRpcs: Record<string, RpcHandler> = {
  get_schedule_events: getScheduleEvents,
  // No teacher has noted cash for the office to confirm.
  get_cash_to_confirm: () => [],
  // The example studio is on monthly updates: it only shows what every studio has today.
  tenant_early_features: () => false,
  // The example users never need to set a password.
  my_login_has_password: () => true,
  // No OpalSwift plan in the example: plans are not part of what a studio tries.
  my_studio_subscription: () => [],
  my_card_account_open: () => false,
  my_invoicing_locked_to: () => null,
  tenant_takbull_connected: () => false,
};
