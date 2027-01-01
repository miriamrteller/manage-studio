/**
 * Moving a booking (change-booking) checks and saves in one database call under the studio's lock,
 * move_booking, the same lock new holds take (bug, 1 Jan 2027). Before, it checked the free times,
 * then clashes, then saved, in separate calls, so two moves, or a move and a new hold, could take
 * the same time. A failed clash read counted as "no clash". The database side, with the times next
 * to a booking and two moves at once, is tested in supabase/tests/package-booking (42_ and run.sh).
 */
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  rpc: vi.fn(),
  slots: vi.fn(),
  updates: [] as Array<{ table: string; patch: unknown }>,
  role: ['tenant_admin'] as string[],
  handler: null as null | ((req: Request) => Promise<Response>),
}));

const TENANT = '00000000-0000-4000-8000-0000000000aa';
const BOOKING = '0b7c4a52-3d1e-4f6a-9b8c-2e5d7f1a3c90';
const START = new Date(Date.now() + 3 * 86400000);
START.setUTCMinutes(0, 0, 0);
const OLD_START = START.toISOString();
const OLD_END = new Date(START.getTime() + 20 * 60000).toISOString();

function fakeService() {
  const from = (table: string) => {
    let patch: unknown = null;
    const row = (): unknown => ({
      user_profiles: { tenant_id: TENANT, role: h.role, email: 'admin@x.test' },
      engagements: { id: BOOKING, tenant_id: TENANT, person_id: 'p1', offering_id: 'o1', status: 'active', booked_starts_at: OLD_START, booked_ends_at: OLD_END },
      tenants: { id: TENANT, name: 'Studio', subdomain: 'studio', currency: 'ILS', language_default: 'en' },
      tenant_scheduling_settings: { late_cancel_hours: 24 },
    } as Record<string, unknown>)[table] ?? null;
    const done = async () => ({ data: row(), error: null });
    const chain: Record<string, unknown> = {
      select: () => chain, eq: () => chain, neq: () => chain, in: () => chain, lt: () => chain, gt: () => chain,
      is: () => chain, limit: () => chain, order: () => chain,
      update: (p: unknown) => { patch = p; h.updates.push({ table, patch }); return chain; },
      insert: async () => ({ data: null, error: null }),
      single: done, maybeSingle: done,
      then: (ok: (v: unknown) => void) => ok({ data: patch ? [] : row(), error: null }),
    };
    return chain;
  };
  return { from, rpc: h.rpc } as never;
}

vi.mock('../../../../supabase/functions/_shared/edge-runtime/supabase.ts', () => ({
  createServiceClient: () => fakeService(),
  requireAuthUser: async () => ({ user: { id: 'u1' } }),
}));
vi.mock('../../../../supabase/functions/_shared/monitoring.ts', () => ({
  withMonitoring: (_name: string, fn: (req: Request) => Promise<Response>) => fn,
}));
vi.mock('../../../../supabase/functions/_shared/authorize-engagement-create.ts', () => ({
  assertCanCreateEngagement: async () => ({ ok: true }),
}));
vi.mock('../../../../supabase/functions/_shared/sync-booking-event.ts', () => ({
  syncBookingEventDelete: async () => {}, syncBookingEventInsert: async () => {},
}));
vi.mock('../../../../supabase/functions/_shared/logged-announcement.ts', () => ({ sendLoggedAnnouncement: async () => true }));
vi.mock('../../../../supabase/functions/_shared/enrolment-recipient.ts', () => ({
  resolveEnrolmentNotificationRecipient: async () => null, resolveTenantAdminNotificationEmails: async () => [],
}));
vi.mock('../../../../supabase/functions/_shared/available-slots.ts', async (orig) => ({
  ...(await orig<Record<string, unknown>>()), availableSlots: h.slots,
}));

beforeAll(async () => {
  vi.stubGlobal('Deno', {
    serve: (fn: (req: Request) => Promise<Response>) => { h.handler = fn; },
    env: { get: () => undefined, toObject: () => ({}) },
  });
  await import('../../../../supabase/functions/change-booking/index.ts');
});

beforeEach(() => {
  h.rpc.mockReset();
  h.slots.mockReset();
  h.updates.length = 0;
  h.role = ['tenant_admin'];
});

async function call(body: Record<string, unknown>) {
  const res = await h.handler!(new Request('https://x.test/change-booking', {
    method: 'POST', headers: { Authorization: 'Bearer t', 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  }));
  return { status: res.status, body: await res.json() };
}

const NEW_START = new Date(START.getTime() + 60 * 60000).toISOString();
const move = { action: 'move', engagement_id: BOOKING, starts_at: NEW_START };

describe('change-booking moves a booking only through move_booking, under the studio lock', () => {
  it('the studio moves a booking: one call checks and saves, with the old time it saw', async () => {
    h.rpc.mockResolvedValue({ data: 'ok', error: null });
    const res = await call(move);
    expect(res).toMatchObject({ status: 200, body: { ok: true } });
    expect(h.rpc).toHaveBeenCalledTimes(1);
    expect(h.rpc).toHaveBeenCalledWith('move_booking', {
      p_tenant_id: TENANT, p_engagement_id: BOOKING, p_old_start: OLD_START, p_new_start: NEW_START,
      p_new_end: new Date(START.getTime() + 80 * 60000).toISOString(), p_offered_only: false,
    });
    // Nothing saves the time behind the lock's back.
    expect(h.updates.filter((u) => u.table === 'engagements')).toEqual([]);
  });

  it('a client may only take a time the booking page offers', async () => {
    h.role = [];
    h.rpc.mockResolvedValue({ data: 'ok', error: null });
    await call(move);
    expect(h.rpc.mock.calls[0][1]).toMatchObject({ p_offered_only: true });
  });

  it('a time someone else took (or the time next to theirs) is refused as taken', async () => {
    h.rpc.mockResolvedValue({ data: 'taken', error: null });
    expect(await call(move)).toMatchObject({ status: 409, body: { error: 'taken' } });
  });

  it('a second press, after the booking already moved, is refused and moves nothing', async () => {
    h.rpc.mockResolvedValue({ data: 'not_changeable', error: null });
    expect(await call(move)).toMatchObject({ status: 409, body: { error: 'not_changeable' } });
  });

  it('when the check fails, it stops: never counted as free', async () => {
    h.rpc.mockResolvedValue({ data: null, error: { message: 'read failed' } });
    expect(await call(move)).toMatchObject({ status: 500, body: { error: 'Could not move the booking' } });
    h.rpc.mockResolvedValue({ data: 'something else', error: null });
    expect(await call(move)).toMatchObject({ status: 409, body: { error: 'not_changeable' } });
  });

  it('"times" offers the booking page times with this booking left out, and a failure says so', async () => {
    h.slots.mockResolvedValue({ slots: [] });
    const body = { action: 'times', engagement_id: BOOKING, start_date: '2027-01-04', end_date: '2027-01-05' };
    expect(await call(body)).toMatchObject({ status: 200, body: { slots: [] } });
    expect(h.slots.mock.calls[0][1]).toMatchObject({ subdomain: 'studio', offeringId: 'o1', movingEngagementId: BOOKING, dates: ['2027-01-04', '2027-01-05'] });
    h.slots.mockRejectedValue(new Error('down'));
    expect(await call(body)).toMatchObject({ status: 500, body: { error: 'Could not check the times' } });
    expect(h.rpc).not.toHaveBeenCalled();
  });
});
