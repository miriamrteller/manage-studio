/**
 * unpaid-plan-kept-for-ever (31 Dec 2026): after 3 declined tries a studio kept everything for
 * ever, with a banner only. Now one gentle pause for every studio that stops paying (owner,
 * 31 Dec 2026, chose 7, 14 and 28 days): no new work, then admin pages, then client bookings,
 * with a kind email 3 days before each step and on the day. The rule itself is in
 * plan-ended-one-rule.test.ts; this holds the emails and the places that pause new work.
 */
import { describe, it, expect, vi } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { makeFakeSupabase } from '../test/fakeSupabase';
import { pauseEmail, pauseEmailDays, pauseEmailDue, runPauseEmails } from '../../../../supabase/functions/_shared/platform-pause-emails';
import { declineEmail } from '../../../../supabase/functions/_shared/payments/takbull/platform-billing-charge';
import { PAUSE_CHECK_IN_DAYS, PAUSE_WARN_DAYS_BEFORE, newWorkPaused } from '@shared/platformPlan';

const STOP = Date.parse('2027-01-06T10:00:00Z'); // a trial that ended at noon in Israel
const at = (iso: string) => new Date(iso);

describe('when each email goes', () => {
  it('3 days before each step, and on the day', () => {
    expect(PAUSE_WARN_DAYS_BEFORE).toBe(3);
    expect(pauseEmailDays(STOP, 'trial')).toEqual({
      check_in: '2027-01-09',
      newWork_soon: '2027-01-10', newWork: '2027-01-13',
      admin_soon: '2027-01-17', admin: '2027-01-20',
      bookings_soon: '2027-01-31', bookings: '2027-02-03',
    });
    expect(pauseEmailDays(STOP, 'cancelled').stopped).toBe('2027-01-06');
    expect(pauseEmailDays(STOP, 'trial').stopped).toBeUndefined();
    // A caring check-in 3 days after it stopped, for every reason (owner, 31 Dec 2026).
    expect(PAUSE_CHECK_IN_DAYS).toBe(3);
    for (const reason of ['trial', 'cancelled', 'unpaid'] as const) expect(pauseEmailDays(STOP, reason).check_in).toBe('2027-01-09');
  });
  it('each once, never an earlier one after a later one, and a missed day sends only the latest', () => {
    expect(pauseEmailDue(STOP, 'trial', at('2027-01-08T08:00:00Z'), [])).toBeNull();
    expect(pauseEmailDue(STOP, 'trial', at('2027-01-09T08:00:00Z'), [])).toBe('check_in');
    expect(pauseEmailDue(STOP, 'trial', at('2027-01-09T08:00:00Z'), ['check_in'])).toBeNull();
    expect(pauseEmailDue(STOP, 'trial', at('2027-01-10T08:00:00Z'), [])).toBe('newWork_soon');
    expect(pauseEmailDue(STOP, 'trial', at('2027-01-11T08:00:00Z'), ['newWork_soon'])).toBeNull();
    expect(pauseEmailDue(STOP, 'trial', at('2027-01-14T08:00:00Z'), [])).toBe('newWork');
    expect(pauseEmailDue(STOP, 'trial', at('2027-01-14T08:00:00Z'), ['admin_soon'])).toBeNull();
    expect(pauseEmailDue(STOP, 'trial', at('2027-02-20T08:00:00Z'), [])).toBe('bookings');
    expect(pauseEmailDue(STOP, 'trial', at('2027-02-20T08:00:00Z'), ['bookings'])).toBeNull();
  });
});

describe('every email is kind and says what is true', () => {
  for (const language of ['en', 'he'] as const) {
    it(`${language}: help, nothing deleted, and paying opens everything`, () => {
      for (const email of ['check_in', 'newWork_soon', 'newWork', 'admin_soon', 'admin', 'bookings_soon', 'bookings'] as const) {
        const m = pauseEmail({ email, reason: 'unpaid', language, studioName: 'Studio Ray', stoppedAt: STOP, planUrl: 'https://x/plan' });
        expect(m.subject).not.toBe('');
        expect(m.html).toContain(language === 'en' ? 'reply to this email' : 'השיבו למייל');
        expect(m.html).toContain(language === 'en' ? 'Nothing has been deleted' : 'שום דבר לא נמחק');
        expect(m.html).toContain(language === 'en' ? 'Update your card' : 'עדכון הכרטיס');
        expect(m.html).not.toMatch(/\{\w+\}/);
      }
    });
  }
  it('the last declined try gives the steps from the day after it, and asks nothing scary', () => {
    const m = declineEmail({ language: 'en', studioName: 'Studio Ray', amountAgorot: 22_900, nextTryOn: null, dueOn: '2027-01-03', settingsUrl: 'https://x' });
    // Last try 10 Jan, so the plan stops at midnight starting 11 Jan.
    expect(m.html).toContain("from 18 January 2027 you can't add");
    expect(m.html).toContain('from 25 January 2027 the admin pages');
    expect(m.html).toContain('from 8 February 2027 online bookings pause');
    expect(m.html).toContain('with the same plan and price');
  });
});

describe('the daily run', () => {
  const tenants = () => [
    { id: 'trial', subdomain: 'a', trial_ends_at: '2027-01-06T10:00:00Z', pause_emails_sent: [] },
    { id: 'paying', subdomain: 'b', trial_ends_at: '2027-01-06T10:00:00Z', pause_emails_sent: [] },
    { id: 'declined', subdomain: 'c', trial_ends_at: '2026-11-01T10:00:00Z', pause_emails_sent: [] },
    { id: 'hq', subdomain: 'hq', trial_ends_at: '2027-01-06T10:00:00Z', pause_emails_sent: [] },
    { id: 'set-up', subdomain: 'd', trial_ends_at: null, pause_emails_sent: [] },
  ];
  const subs = () => [
    { tenant_id: 'paying', card_last4: '4242', next_charge_on: '2027-02-06', failed_attempts: 0, cancel_at_period_end: false, founder: false, free_until: null },
    { tenant_id: 'declined', card_last4: '4242', next_charge_on: '2027-01-03', failed_attempts: 3, cancel_at_period_end: false, founder: false, free_until: null },
  ];

  it('sends the step due to each studio that stopped paying, once, and never to a paying studio, HQ or a studio OpalSwift set up', async () => {
    const { db, client } = makeFakeSupabase({ tenants: tenants(), studio_subscriptions: subs() } as Record<string, Array<Record<string, unknown>>>);
    const send = vi.fn(async (_id: string, _email: string, _reason: string, _stoppedAt: number) => undefined);
    const now = () => at('2027-01-14T08:00:00Z');
    expect(await runPauseEmails(client as never, { send, now })).toEqual({ sent: 2 });
    expect(send).toHaveBeenCalledWith('trial', 'newWork', 'trial', STOP);
    // Declined on 3, 6 and 10 Jan: stopped at midnight starting 11 Jan, so 14 Jan is its caring check-in.
    expect(send).toHaveBeenCalledWith('declined', 'check_in', 'unpaid', Date.parse('2027-01-10T22:00:00Z'));
    expect(db.tables.tenants.find((t) => t.id === 'trial')?.pause_emails_sent).toEqual(['2027-01-06:newWork']);
    // A second press the same day sends nothing new.
    expect(await runPauseEmails(client as never, { send, now })).toEqual({ sent: 0 });
    // Its first step reminder is 15 Jan.
    expect(await runPauseEmails(client as never, { send, now: () => at('2027-01-15T08:00:00Z') })).toEqual({ sent: 1 });
    expect(send).toHaveBeenLastCalledWith('declined', 'newWork_soon', 'unpaid', Date.parse('2027-01-10T22:00:00Z'));
    expect(send.mock.calls.map((c) => c[0])).not.toContain('paying');
    expect(send.mock.calls.map((c) => c[0])).not.toContain('hq');
    expect(send.mock.calls.map((c) => c[0])).not.toContain('set-up');
  });

  it('a new card opens the studio again: no more pause emails', async () => {
    const paid = subs().map((x) => (x.tenant_id === 'declined' ? { ...x, failed_attempts: 0 } : x));
    const { client } = makeFakeSupabase({ tenants: tenants().filter((t) => t.id === 'declined'), studio_subscriptions: paid } as Record<string, Array<Record<string, unknown>>>);
    const send = vi.fn(async () => undefined);
    expect(await runPauseEmails(client as never, { send, now: () => at('2027-01-15T08:00:00Z') })).toEqual({ sent: 0 });
  });

  it('a failed read stops the run (nobody is told on a guess), and a failed send does not stop the others', async () => {
    const { client } = makeFakeSupabase({ tenants: tenants(), studio_subscriptions: subs() } as Record<string, Array<Record<string, unknown>>>);
    const down: unknown = new Proxy({}, {
      get: (_t, key) => (key === 'then'
        ? (ok: (v: unknown) => unknown) => ok({ data: null, error: { message: 'down' } })
        : () => down),
    });
    const broken = { from: (table: string) => (table === 'studio_subscriptions' ? down : client.from(table)) };
    const send = vi.fn(async () => undefined);
    await expect(runPauseEmails(broken as never, { send, now: () => at('2027-01-14T08:00:00Z') })).rejects.toThrow('down');
    expect(send).not.toHaveBeenCalled();

    const failing = vi.fn(async (id: string) => {
      if (id === 'trial') throw new Error('mail down');
    });
    const other = tenants().map((t) => (t.id === 'declined' ? { ...t, trial_ends_at: '2027-01-06T10:00:00Z' } : t));
    const { client: c2 } = makeFakeSupabase({ tenants: other, studio_subscriptions: [] } as Record<string, Array<Record<string, unknown>>>);
    expect(await runPauseEmails(c2 as never, { send: failing, now: () => at('2027-01-14T08:00:00Z') })).toEqual({ sent: 2 });
    expect(failing).toHaveBeenCalledTimes(3);
  });
});

describe('the places that add new work wait kindly in the first step', () => {
  it('only from the first step', () => {
    expect(newWorkPaused('open')).toBe(false);
    expect(newWorkPaused('trial')).toBe(false);
    expect(newWorkPaused('unpaid')).toBe(false);
    expect(newWorkPaused('limited')).toBe(true);
    expect(newWorkPaused('ended')).toBe(true);
    expect(newWorkPaused('bookings_closed')).toBe(true);
  });
  it('new client, class, project, import and group email each show the kind note', () => {
    const root = join(__dirname, '..');
    // Every "Add client" dialog, including ones added later (AddAdultClientDialog came after the
    // list was first written and was missed).
    const addDialogs = readdirSync(join(root, 'features/client-actions'))
      .filter((n) => /^Add\w*ClientDialog\.tsx$/.test(n))
      .map((n) => `features/client-actions/${n}`);
    expect(addDialogs.length).toBeGreaterThanOrEqual(2);
    for (const f of [
      ...addDialogs,
      'features/classes/components/ClassForm.tsx',
      'features/jobs/components/JobCreateForm.tsx',
      'pages/ImportPage.tsx',
      'features/notifications-admin/components/NotificationBlastForm.tsx',
    ]) {
      const src = readFileSync(join(root, f), 'utf8');
      expect(src, f).toMatch(/useNewWorkPaused\(\)/);
      expect(src, f).toMatch(/<NewWorkPausedNote/);
    }
  });
  it('nothing about money or existing clients waits: payments, receipts and asking for a payment never use it', () => {
    const root = join(__dirname, '..');
    for (const f of ['features/ask-payment', 'features/receipts', 'features/pay-direct', 'features/finance']) {
      const out = execList(join(root, f));
      for (const file of out) expect(readFileSync(file, 'utf8'), file).not.toMatch(/useNewWorkPaused/);
    }
  });
});

function execList(dir: string): string[] {
  const out: string[] = [];
  let names: string[] = [];
  try {
    names = readdirSync(dir);
  } catch {
    return out;
  }
  for (const n of names) {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) out.push(...execList(p));
    else if (/\.tsx?$/.test(n)) out.push(p);
  }
  return out;
}
