/**
 * The one reminder to people who left an email on opalswift.com (29 Dec 2026): only to people who
 * ticked news, the day after, once, never on Shabbat or a holiday, with "פרסומת" and a stop link.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { makeFakeSupabase } from '../test/fakeSupabase';
import { continueSignupUrl, REMINDERS_PER_RUN, runSignupReminders, signupReminderEmail } from '../../../../supabase/functions/_shared/signup-reminder';
import { signupLeadAnswer } from '@shared/signupLead';

const HQ = '00000000-0000-4000-8000-0000000000f0';
const id = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;
type Rows = Array<Record<string, unknown>>;
/** Wednesday 30 December 2026, 06:41 in Israel: the daily run. */
const WED = new Date('2026-12-30T04:41:00Z');

beforeEach(() => {
  const env: Record<string, string> = { APP_ROOT_DOMAIN: 'opalswift.com' };
  vi.stubGlobal('Deno', { env: { get: (k: string) => env[k] } });
});
afterEach(() => vi.unstubAllGlobals());

const lead = (n: number, over: Record<string, unknown> = {}) => ({
  id: id(n), tenant_id: HQ, email: `p${n}@example.com`, name: 'p', stage: 'new', language: 'he',
  answers: { opalswift_trial: signupLeadAnswer('email') }, ...over,
});
const tick = (n: number, at: string, over: Record<string, unknown> = {}) => ({
  tenant_id: HQ, lead_id: id(n), kind: 'marketing_email', granted: true, source: 'signup', created_at: at, ...over,
});

function seed(leads: Rows, consent_records: Rows, more: Record<string, Rows> = {}) {
  const fake = makeFakeSupabase({
    tenants: [{ id: HQ, subdomain: 'hq', name: 'OpalSwift', language_default: 'en', contact_email: 'hello@opalswift.com', legal_profile: { address: 'Jerusalem' } }],
    leads, consent_records, platform_hq_leads: [], user_profiles: [], platform_private_codes: [], notification_log: [], ...more,
  } as Record<string, Rows>);
  const client = fake.client as unknown as { rpc: unknown; from: (t: string) => unknown };
  client.rpc = async () => ({ data: 'secret', error: null });
  // The database's one-per-key rule (idx_notification_log_dunning_key).
  const from = client.from;
  client.from = (table: string) => {
    const query = from(table) as { insert: (row: { variables: { dunning_key: string } }) => unknown };
    if (table !== 'notification_log') return query;
    const insert = query.insert.bind(query);
    query.insert = (row) =>
      fake.db.tables.notification_log.some((r) => (r.variables as { dunning_key: string }).dunning_key === row.variables.dunning_key)
        ? { select: () => ({ single: async () => ({ data: null, error: { code: '23505' } }) }) }
        : insert(row);
    return query;
  };
  return fake;
}
async function run(fake: ReturnType<typeof seed>, now = WED) {
  const sent: Array<{ to: string; subject: string; html: string; replyTo?: string }> = [];
  const send = async (m: (typeof sent)[number]) => {
    sent.push(m);
    return { id: 'm1', delivered: [], queued: [], permanentBounces: [] };
  };
  const counts = await runSignupReminders(fake.client as never, { now: () => now, from: 'OpalSwift <no-reply@opalswift.com>', send: send as never });
  return { sent, counts };
}

describe('who gets it', () => {
  it('someone who ticked yesterday and has no studio, once', async () => {
    const fake = seed([lead(1)], [tick(1, '2026-12-29T10:00:00Z')]);
    const first = await run(fake);
    expect(first.counts).toEqual({ sent: 1, failed: 0 });
    expect(first.sent[0]).toMatchObject({ to: 'p1@example.com', replyTo: 'hello@opalswift.com' });
    expect(fake.db.tables.notification_log).toEqual([expect.objectContaining({ status: 'sent', template_name: 'platform_signup_reminder' })]);
    // The stop link is personal, so the log never holds it.
    expect(JSON.stringify(fake.db.tables.notification_log)).not.toContain('unsubscribe');
    expect((await run(fake)).sent).toEqual([]);
    expect((await run(fake, new Date('2026-12-31T04:41:00Z'))).sent).toEqual([]);
  });

  it('nobody else', async () => {
    const at = '2026-12-29T10:00:00Z';
    const fake = seed(
      [
        lead(1), // never ticked
        lead(2), // ticked, then stopped
        lead(3, { stage: 'trial_booked' }), // on free trial
        lead(4, { stage: 'lost' }),
        lead(5), // linked to a trial studio
        lead(6), // already runs a studio
        lead(7), // ticked minutes ago
        lead(8), // ticked weeks ago
        lead(9, { answers: { opalswift_trial: signupLeadAnswer('studio') } }),
      ],
      [
        tick(2, at), tick(2, '2026-12-29T12:00:00Z', { granted: false, source: 'unsubscribe' }),
        ...[3, 4, 5, 6, 9].map((n) => tick(n, at)),
        tick(7, '2026-12-30T04:00:00Z'),
        tick(8, '2026-12-10T10:00:00Z'),
      ],
      { platform_hq_leads: [{ hq_tenant_id: HQ, lead_id: id(5), tenant_id: 's' }], user_profiles: [{ email: 'p6@example.com', role: ['tenant_admin'] }] },
    );
    expect((await run(fake)).sent).toEqual([]);
  });

  it('not someone with an open founder place, whose price is another one', async () => {
    const at = '2026-12-29T10:00:00Z';
    const fake = seed([lead(1), lead(2)], [tick(1, at), tick(2, at)], {
      platform_private_codes: [{ email: 'p1@example.com', ended_at: null }, { email: 'p2@example.com', ended_at: at }],
    });
    expect((await run(fake)).sent.map((m) => m.to)).toEqual(['p2@example.com']);
  });

  it('waits for Shabbat to pass', async () => {
    const fake = seed([lead(1)], [tick(1, '2027-01-01T08:00:00Z')]);
    expect((await run(fake, new Date('2027-01-02T04:41:00Z'))).sent).toEqual([]);
    const sunday = await run(fake, new Date('2027-01-03T04:41:00Z'));
    expect(sunday.sent).toHaveLength(1);
    expect(sunday.sent[0].html).not.toContain('אתמול');
  });

  it('one that failed may still have arrived, so it never goes again', async () => {
    const fake = seed([lead(1)], [tick(1, '2026-12-29T10:00:00Z')]);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    let tries = 0;
    const send = (async () => { tries += 1; throw new Error('timed out'); }) as never;
    const deps = { from: 'OpalSwift <no-reply@opalswift.com>', send };
    expect(await runSignupReminders(fake.client as never, { ...deps, now: () => WED })).toEqual({ sent: 0, failed: 1 });
    expect(fake.db.tables.notification_log).toEqual([expect.objectContaining({ status: 'failed' })]);
    expect(await runSignupReminders(fake.client as never, { ...deps, now: () => new Date('2026-12-31T04:41:00Z') })).toEqual({ sent: 0, failed: 0 });
    expect(tries).toBe(1);
  });

  it('a flood of addresses never becomes a flood of emails: who ticked first goes first, the rest the next day', async () => {
    const n = REMINDERS_PER_RUN + 5;
    const uid = (i: number) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`;
    const many = Array.from({ length: n }, (_, i) => i);
    const fake = seed(
      many.map((i) => lead(1, { id: uid(i), email: `f${i}@example.com` })),
      many.map((i) => tick(1, i === n - 1 ? '2026-12-28T10:00:00Z' : '2026-12-29T10:00:00Z', { id: `c${i}`, lead_id: uid(i) })),
    );
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const first = await run(fake);
    expect(first.sent).toHaveLength(REMINDERS_PER_RUN);
    expect(first.sent[0].to).toBe(`f${n - 1}@example.com`);
    const next = await run(fake, new Date('2026-12-31T04:41:00Z'));
    expect(next.sent).toHaveLength(5);
    expect(new Set([...first.sent, ...next.sent].map((m) => m.to)).size).toBe(n);
  });

  it('without a stop link it is not sent, and is tried again the next day', async () => {
    const fake = seed([lead(1)], [tick(1, '2026-12-29T10:00:00Z')]);
    const client = fake.client as unknown as { rpc: unknown };
    const working = client.rpc;
    client.rpc = async () => ({ data: null, error: { message: 'down' } });
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect((await run(fake)).counts).toEqual({ sent: 0, failed: 1 });
    client.rpc = working;
    expect((await run(fake, new Date('2026-12-31T04:41:00Z'))).counts.sent).toBe(1);
  });
});

const SENDER = {
  name: 'OpalSwift',
  address: 'Jerusalem',
  email: 'hello@opalswift.com',
};

describe('the email', () => {
  const base = {
    today: '2026-12-30', tickedOn: '2026-12-29', continueUrl: 'https://app.opalswift.com/signup?lang=en#email=a%40b.co&news=en',
    stopUrl: 'https://hq.opalswift.com/unsubscribe/t', sender: SENDER,
  };
  it('has everything the law asks for, in both languages', () => {
    for (const language of ['en', 'he'] as const) {
      const m = signupReminderEmail({ ...base, language });
      expect(m.subject).toMatch(/^פרסומת: /);
      expect(m.html).toContain('OpalSwift, Jerusalem');
      expect(m.html).toContain('hello@opalswift.com');
      expect(m.html).toContain('href="https://hq.opalswift.com/unsubscribe/t"');
      expect(m.html).toContain(`dir="${language === 'he' ? 'rtl' : 'ltr'}"`);
      expect(m.html).not.toMatch(/\{\w+\}/);
    }
    expect(signupReminderEmail({ ...base, language: 'en' }).html).toContain('yesterday');
  });
  it('says the launch price while it runs, then the normal prices, never ₪99', () => {
    const jan = signupReminderEmail({ ...base, language: 'en', today: '2027-01-31', tickedOn: '2027-01-30' }).html;
    expect(jan).toContain('149');
    expect(jan).toContain('Join by 31 January:');
    const feb = signupReminderEmail({ ...base, language: 'en', today: '2027-02-01', tickedOn: '2027-01-31' }).html;
    expect(feb).not.toContain('149');
    expect(feb).toContain('2,388');
    for (const html of [jan, feb]) expect(html).not.toMatch(/₪\s?99\b/);
  });
  it('opens sign-up with the email after the #, where no server sees it', () => {
    const url = new URL(continueSignupUrl('a+b@example.com', 'he'));
    expect(url.origin + url.pathname + url.search).toBe('https://app.opalswift.com/signup?lang=he');
    expect(new URLSearchParams(url.hash.slice(1)).get('email')).toBe('a+b@example.com');
  });
});
