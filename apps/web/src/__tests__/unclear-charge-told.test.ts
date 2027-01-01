/**
 * A card payment with no clear answer is never left waiting unseen (1 Jan 2027, from the review
 * of #1438). Takbull and Grow keep such a payment waiting for the provider's notice, and write
 * payment.charge_unclear; until now nobody told the studio if the notice never came. The daily run
 * emails the studio once, a day later, to check with its provider. It never charges.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';

type Row = Record<string, unknown>;
const h = vi.hoisted(() => ({ sent: [] as Array<{ key: string; to: string; subject: string; body: string }>, sendFails: false }));

vi.mock('../../../../supabase/functions/_shared/enrolment-recipient.ts', () => ({
  resolveEnrolmentNotificationRecipient: async () => ({ email: 'client@example.test', name: 'Client A', personId: 'p1' }),
  resolveTenantAdminNotificationEmails: async () => ['studio@example.test'],
}));
vi.mock('../../../../supabase/functions/_shared/logged-announcement.ts', () => ({
  sendLoggedAnnouncementOnce: async (_s: unknown, p: { key: string; to: string; subject: string; body: string }) => {
    if (h.sendFails) return 'failed';
    if (h.sent.some((m) => m.key === p.key)) return 'already';
    h.sent.push({ key: p.key, to: p.to, subject: p.subject, body: p.body });
    return 'sent';
  },
}));

import { tellUnclearCharges, UNCLEAR_CHARGE_WAIT_MS } from '../../../../supabase/functions/_shared/payments/unclear-charges';

function fakeDb(tables: Record<string, Row[]>, fail?: string) {
  const from = (table: string) => {
    const filters: Array<(r: Row) => boolean> = [];
    const run = () => {
      if (fail === table) return { data: null, error: { message: 'broken' } };
      return { data: (tables[table] ?? []).filter((r) => filters.every((f) => f(r))).map((r) => ({ ...r })), error: null };
    };
    const q: Record<string, unknown> = {
      select: () => q,
      eq: (k: string, v: unknown) => (filters.push((r) => r[k] === v), q),
      gte: (k: string, v: string) => (filters.push((r) => String(r[k]) >= v), q),
      lte: (k: string, v: string) => (filters.push((r) => String(r[k]) <= v), q),
      order: () => q,
      range: () => q,
      single: () => { const r = run(); return Promise.resolve({ data: r.data?.[0] ?? null, error: r.error }); },
      maybeSingle: () => { const r = run(); return Promise.resolve({ data: r.data?.[0] ?? null, error: r.error }); },
      then: (ok: (v: unknown) => void, bad?: (e: unknown) => void) => Promise.resolve(run()).then(ok, bad),
    };
    return q;
  };
  return { from } as unknown as SupabaseClient;
}

const now = new Date('2027-01-05T10:00:00Z');
const at = (ms: number) => new Date(now.getTime() - ms).toISOString();
function world(status = 'pending', noted = at(UNCLEAR_CHARGE_WAIT_MS + 60_000)): Record<string, Row[]> {
  return {
    audit_log: [{ id: 'a1', tenant_id: 't1', action: 'payment.charge_unclear', entity_id: 'pay1', created_at: noted }],
    payments: [{ id: 'pay1', tenant_id: 't1', person_id: 'p1', status, total_amount_minor: 4900, currency: 'ILS' }],
    tenants: [{ id: 't1', name: 'Studio', currency: 'ILS', language_default: 'en' }],
  };
}

beforeEach(() => {
  h.sent.length = 0;
  h.sendFails = false;
});

describe('a card payment with no clear answer', () => {
  it('still waiting a day later: the studio is told once to check, in its language', async () => {
    const db = world();
    await tellUnclearCharges(fakeDb(db), now);
    await tellUnclearCharges(fakeDb(db), now);
    expect(h.sent).toHaveLength(1);
    expect(h.sent[0].to).toBe('studio@example.test');
    expect(h.sent[0].subject).toBe('Please check a card payment: Client A');
    expect(h.sent[0].body).toMatch(/₪49/);
    expect(h.sent[0].body).toMatch(/check with your payment provider whether the money came in/);
  });

  it('settled meanwhile (the notice came): nobody is emailed', async () => {
    await tellUnclearCharges(fakeDb(world('succeeded')), now);
    expect(h.sent).toEqual([]);
  });

  it('less than a day old: left to its notice for now', async () => {
    await tellUnclearCharges(fakeDb(world('pending', at(60_000))), now);
    expect(h.sent).toEqual([]);
  });

  it('another studio\'s payment with the same id is never read as this one', async () => {
    const db = world();
    db.payments[0].tenant_id = 't2';
    await tellUnclearCharges(fakeDb(db), now);
    expect(h.sent).toEqual([]);
  });

  it('a list that fails is never "nothing to do": the run fails', async () => {
    await expect(tellUnclearCharges(fakeDb(world(), 'audit_log'), now)).rejects.toThrow(/Could not list/);
  });

  it('a failed email fails the run, so the next run tries again', async () => {
    h.sendFails = true;
    await expect(tellUnclearCharges(fakeDb(world()), now)).rejects.toThrow(/1 of 1/);
  });
});
