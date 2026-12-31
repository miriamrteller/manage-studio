/**
 * The monthly payment reminders, run day by day (owner yes, 31 Dec 2026, on the drawing): the studio
 * hears 2 days before, each family that still owes hears twice at most, recording the payment stops
 * it, and Owed to you shows the same months.
 * Run: pnpm -C apps/web test monthly-fee-reminders.test.ts
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { makeGrowFakeService } from './helpers/growFakeService';
import {
  runMonthlyFeeReminders,
  type MonthlyFeeDeps,
} from '../../../../supabase/functions/_shared/collections/monthly-fee-reminders.ts';
import { EmailBouncedError, EmailResultUnknownError } from '../../../../supabase/functions/_shared/email-client.ts';
import { monthlyFeeRecipients } from '../../../../supabase/functions/_shared/collections/monthly-fees.ts';
import { resolveEnrolmentNotificationRecipient } from '../../../../supabase/functions/_shared/enrolment-recipient.ts';
import { loadOwedItems } from '../../../../supabase/functions/_shared/owed/load-owed.ts';
import { renderPaymentReminderHtml } from '../../../../supabase/functions/_shared/render-payment-email.ts';
import { ownDunningWords } from '../../../../supabase/functions/_shared/collections/build-dunning-email-context.ts';

const T = 'studio-1';
type Row = Record<string, unknown>;

/** One child's place in a monthly class; the parent has the email. */
function family(n: number, over: { plan?: Row; place?: Row; person?: Row; offering?: Row } = {}) {
  const plan = {
    id: `plan-${n}`, tenant_id: T, engagement_id: `place-${n}`, billing_account_id: `pays-${n}`, status: 'active', attempt_count: 0,
    next_billing_date: '2027-02-01', last_period: null, amount_minor: null, amount_note: null, created_at: '2027-01-02T08:00:00Z', ...over.plan,
  };
  const child = { id: `child-${n}`, tenant_id: T, name: `Child${n} Levi`, email: null, account_id: `home-${n}`, status: 'active', ...over.person };
  const offering = { name: 'Ballet 6 to 8', price_minor: 18000, currency: 'ILS', billing_mode: 'recurring', day_of_week: null, season: null, ...over.offering };
  return {
    plan,
    place: {
      id: `place-${n}`, tenant_id: T, person_id: child.id, offering_id: 'ballet', status: 'active', billing_account_id: `pays-${n}`,
      discount_minor: 0, first_discount_minor: 0, discount_lines: [], person: { name: child.name, status: child.status }, offering, billing_schedule: plan, ...over.place,
    },
    people: [child, { id: `parent-${n}`, tenant_id: T, name: `Parent${n} Levi`, email: `parent${n}@example.test`, account_id: null, status: 'active' }],
    member: { tenant_id: T, account_id: `home-${n}`, person_id: `parent-${n}`, role: 'account_holder' },
    first: { id: `pay-${n}`, tenant_id: T, engagement_id: `place-${n}`, provider: 'manual', charge_type: 'initial', status: 'succeeded', created_at: '2027-01-02T08:00:00Z' },
  };
}

function studio(families: ReturnType<typeof family>[], over: { tenant?: Row; tables?: Record<string, Row[]> } = {}) {
  return makeGrowFakeService({
    tables: {
      tenants: [{
        id: T, name: 'Little Steps', subdomain: 'little-steps', custom_domain: null, currency: 'ILS', language_default: 'en', primary_color: '#4A58E8', accent_color: '#21D1C2',
        email_texts: {}, early_features: false, payment_provider: 'offline', takes_cards: true, contact_email: 'hello@example.test', from_email: null, from_email_verified_at: null,
        offline_payment_instructions: 'Cash at the desk', offline_instructions_choice: null, ...over.tenant,
      }],
      user_profiles: [{ id: 'admin-1', tenant_id: T, email: 'owner@example.test', language: 'en', role: ['tenant_admin'], is_platform_support: false }],
      billing_schedules: families.map((f) => f.plan),
      engagements: families.map((f) => f.place),
      people: families.flatMap((f) => f.people),
      account_members: families.map((f) => f.member),
      payments: families.map((f) => f.first),
      payment_method_tokens: [],
      enrolment_month_balances: [],
      billing_month_adjustments: [],
      contact_preferences: [],
      tenant_automatic_emails: [],
      notification_log: [],
      tenant_pay_ways: [],
      ...over.tables,
    },
  });
}

function inbox() {
  const mail: Array<{ to: string; subject: string; body: string }> = [];
  const problems: string[] = [];
  const deps: MonthlyFeeDeps = {
    sendHtml: (async (m: { to: string; subject: string; text?: string }) => {
      mail.push({ to: m.to, subject: m.subject, body: m.text ?? '' });
      return { id: null, delivered: [m.to], queued: [], permanentBounces: [] };
    }) as unknown as MonthlyFeeDeps['sendHtml'],
    sendRendered: (async (m: { to: string; subject: string; renderInput: { variables: Row; language: 'en' | 'he'; schoolName: string } }) => {
      const v = m.renderInput.variables;
      const html = renderPaymentReminderHtml({
        language: m.renderInput.language, schoolName: m.renderInput.schoolName, recipientName: String(v.recipientName), amountFormatted: String(v.amountFormatted),
        className: String(v.enrolledClassName), dueDate: String(v.dueDate), paymentUrl: String(v.paymentUrl), description: String(v.description), primaryColor: '#4A58E8', accentColor: '#21D1C2',
        intro: String(v.intro), ctaButton: String(v.ctaButton), afterText: String(v.afterText),
        offline: v.offlinePayment ? { instructions: String(v.offlineInstructions), ways: [] } : undefined,
      });
      mail.push({ to: m.to, subject: m.subject, body: html });
      return { id: null, delivered: [m.to], queued: [], permanentBounces: [] };
    }) as unknown as MonthlyFeeDeps['sendRendered'],
    payPage: async () => null,
    report: (async (err: unknown) => { problems.push(String(err)); }) as unknown as MonthlyFeeDeps['report'],
  };
  return { mail, problems, deps };
}

/** Every morning from one day to another, twice a day, as the schedule runs it. */
async function live(service: never, deps: MonthlyFeeDeps, from: string, to: string, onDay?: (day: string) => void) {
  for (let t = Date.parse(`${from}T06:20:00Z`); t <= Date.parse(`${to}T06:20:00Z`); t += 86_400_000) {
    const day = new Date(t).toISOString().slice(0, 10);
    onDay?.(day);
    for (const at of [t, t + 3 * 3_600_000]) {
      vi.setSystemTime(at);
      await runMonthlyFeeReminders(service, day, deps);
    }
  }
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.stubEnv('APP_ROOT_DOMAIN', 'opalswift.test');
  vi.stubEnv('PLATFORM_EMAIL_DOMAIN', 'opalswift.test');
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('a month nobody recorded', () => {
  it('February: the studio on the 3rd, the family on the 5th and the 15th, and nothing more', async () => {
    const { service, tables } = studio([family(1)]);
    const { mail, deps, problems } = inbox();
    const days: string[] = [];
    let seen = 0;
    await live(service, deps, '2027-02-01', '2027-02-28', (day) => {
      if (mail.length > seen) days.push(...mail.slice(seen).map((m) => m.to.split('@')[0]));
      seen = mail.length;
      if (day === '2027-02-03' || day === '2027-02-05') expect(mail).toHaveLength(day === '2027-02-03' ? 0 : 1);
      if (day === '2027-02-06') expect(mail).toHaveLength(2);
      if (day === '2027-02-15') expect(mail).toHaveLength(2);
      if (day === '2027-02-16') expect(mail).toHaveLength(3);
    });
    expect(problems).toEqual([]);
    expect(mail.map((m) => m.to)).toEqual(['owner@example.test', 'parent1@example.test', 'parent1@example.test']);
    expect(mail[0].subject).toBe('February class fees: 1 reminder goes out on February 5');
    expect(mail[0].body).toContain("Child1 Levi · Ballet 6 to 8, February · ₪180");
    expect(mail[0].body).toContain('https://little-steps.opalswift.test/admin/finance/owed');
    expect(mail[1].subject).toBe("Child1's Ballet 6 to 8: February is still open");
    expect(mail[1].body).toContain('isn&#39;t paid yet.');
    expect(mail[1].body).toContain('Already paid? Thank you, and please tell the studio so they can record it.');
    expect(mail[1].body).toContain('Cash at the desk');
    // Nothing untrue is left from the usual reminder.
    expect(mail[1].body).not.toContain('please ignore this email');
    expect(mail[1].body).not.toContain('pay from your account');
    expect(tables.engagements[0].status).toBe('active');
  });

  it('recording the payment stops them', async () => {
    const { service, tables } = studio([family(1)]);
    const { mail, deps } = inbox();
    await live(service, deps, '2027-02-01', '2027-02-28', (day) => {
      if (day === '2027-02-04') {
        const paid = { next_billing_date: '2027-03-01' };
        Object.assign(tables.billing_schedules[0], paid);
        Object.assign(tables.engagements[0].billing_schedule as Row, paid);
      }
    });
    expect(mail.map((m) => m.to)).toEqual(['owner@example.test']);
  });

  it('two months open: one email names both, with the two together', async () => {
    const { service } = studio([family(1, { plan: { next_billing_date: '2027-01-01' } })]);
    const { mail, deps } = inbox();
    await live(service, deps, '2027-02-01', '2027-02-05');
    expect(mail[1].subject).toBe("Child1's Ballet 6 to 8: January and February are still open");
    expect(mail[1].body).toContain('₪360 together');
  });

  it('writes to a Hebrew-speaking family in Hebrew', async () => {
    const { service } = studio([family(1)], { tenant: { language_default: 'he' }, tables: { user_profiles: [{ id: 'a', tenant_id: T, email: 'owner@example.test', language: 'he', role: ['tenant_admin'], is_platform_support: false }] } });
    const { mail, deps } = inbox();
    await live(service, deps, '2027-02-01', '2027-02-05');
    expect(mail[0].subject).toContain('תשלומי פברואר');
    expect(mail[1].subject).toContain('התשלום על פברואר עוד פתוח');
    expect(mail[1].body).toContain('כבר שילמתם? תודה!');
  });
});

describe('who is never reminded', () => {
  const cases: Array<[string, Parameters<typeof studio>]> = [
    ['a pupil who left', [[family(1, { place: { status: 'cancelled' } })]]],
    ['a family that turned email off in one of two saved choices', [[family(1)], { tables: { contact_preferences: [{ tenant_id: T, person_id: 'parent-1', email_opted_in: true }, { tenant_id: T, person_id: 'parent-1', email_opted_in: false }] } }]],
    ['a paused plan', [[family(1, { plan: { status: 'paused' } })]]],
    ['a pupil who is not active', [[family(1, { person: { status: 'inactive' } })]]],
    ['a family that turned email off', [[family(1)], { tables: { contact_preferences: [{ tenant_id: T, person_id: 'parent-1', email_opted_in: false }] } }]],
    ['a family whose card is charged each month', [[family(1)], { tenant: { payment_provider: 'grow' }, tables: { payment_method_tokens: [{ id: 'c', billing_account_id: 'pays-1', provider: 'grow', revoked_at: null }] } }]],
    ['a family whose card payment failed (it has its own emails)', [[family(1, { plan: { attempt_count: 1 } })]]],
    ['a studio that switched them off', [[family(1)], { tables: { tenant_automatic_emails: [{ tenant_id: T, email_key: 'monthly_reminder', enabled: false, month_days: null }] } }]],
    ['a plan from before OpalSwift followed monthly fees', [[family(1, { plan: { next_billing_date: '2026-11-01' } })]]],
    ['a class whose term is over', [[family(1, { plan: { next_billing_date: '2027-01-01' }, offering: { season: { start_date: '2026-10-01', end_date: '2027-01-30' } } })]]],
  ];
  it.each(cases)('%s', async (_, args) => {
    const { service } = studio(...args);
    const { mail, deps } = inbox();
    await live(service, deps, '2027-02-01', '2027-02-28');
    expect(mail.map((m) => m.subject)).toEqual([]);
  });
});

describe('money that already came in', () => {
  const season = (start_date: string) => ({ start_date, end_date: '2027-06-30' });
  const month = async (service: never, from: string, to: string) => {
    const { mail, deps } = inbox();
    await live(service, deps, from, to);
    return mail.map((m) => m.subject);
  };
  const paidIn = (period: string, paid: number, due = 18000) => ({
    tenant_id: T, engagement_id: 'place-1', period, due_minor: due, paid_minor: paid, left_minor: Math.max(0, due - paid), first_paid_at: `${period}-02`,
    engagement: { id: 'place-1', person_id: 'child-1', status: 'active', person: { name: 'Child1 Levi' }, offering: { name: 'Ballet 6 to 8', currency: 'ILS' } },
  });

  describe('paid before the classes start, on a plan made before 2027', () => {
    // Paid in one month for a class that starts in a later one; the plan was made for the month after paying.
    const early = (paid: string, plan: string, starts: string, more: Row[] = []) => {
      const f = family(1, {
        plan: { next_billing_date: `${plan}-01`, created_at: `${paid}-20T08:00:00Z` },
        place: { season: season(`${starts}-05`) },
        offering: { season: season(`${starts}-05`) },
      });
      Object.assign(f.first, { paid_for_period: paid, created_at: `${paid}-20T08:00:00Z` });
      return studio([f], { tables: { enrolment_month_balances: [paidIn(paid, 18000), ...more] } }).service;
    };
    it('their first month is never asked for, the second one is', async () => {
      expect(await month(early('2026-12', '2027-01', '2027-01'), '2027-01-01', '2027-01-31')).toEqual([]);
      expect((await month(early('2026-12', '2027-01', '2027-01'), '2027-02-01', '2027-02-28'))[1]).toBe("Child1's Ballet 6 to 8: February is still open");
      expect(await month(early('2026-11', '2026-12', '2027-01'), '2027-01-01', '2027-01-31')).toEqual([]);
      expect(await month(early('2026-11', '2026-12', '2027-01'), '2027-02-01', '2027-02-28')).toHaveLength(3);
    });
    it('and once the second is recorded (kept on the plan’s earlier month), nobody is reminded', async () => {
      expect(await month(early('2026-12', '2027-02', '2027-01', [paidIn('2027-01', 18000)]), '2027-02-01', '2027-02-28')).toEqual([]);
      expect(await month(early('2026-11', '2027-01', '2027-01', [paidIn('2026-12', 18000)]), '2027-02-01', '2027-02-28')).toEqual([]);
      expect(await month(early('2026-12', '2027-02', '2027-03', [paidIn('2027-01', 18000)]), '2027-04-01', '2027-04-30')).toEqual([]);
      expect(await month(early('2026-12', '2027-02', '2027-03', [paidIn('2027-01', 18000)]), '2027-05-01', '2027-05-31')).toHaveLength(3);
    });
    it('a plan made since then already starts after it, so its next month is asked for', async () => {
      const f = family(1, { plan: { next_billing_date: '2027-03-01', created_at: '2027-01-20T08:00:00Z' }, place: { season: season('2027-02-05') }, offering: { season: season('2027-02-05') } });
      Object.assign(f.first, { paid_for_period: '2027-01' });
      expect(await month(studio([f], { tables: { enrolment_month_balances: [paidIn('2027-01', 18000)] } }).service, '2027-03-01', '2027-03-31')).toHaveLength(3);
    });
  });

  it('three months paid before the classes start pay three', async () => {
    const f = family(1, { plan: { next_billing_date: '2027-01-01' }, place: { season: season('2027-01-05') }, offering: { season: season('2027-01-05') } });
    Object.assign(f.first, { paid_for_period: '2026-12' });
    const s = () => studio([structuredClone(f)], { tables: { enrolment_month_balances: [paidIn('2026-12', 3 * 18000)] } }).service;
    expect(await month(s(), '2027-02-01', '2027-02-28')).toEqual([]);
    expect(await month(s(), '2027-03-01', '2027-03-31')).toEqual([]);
    expect((await month(s(), '2027-04-01', '2027-04-30'))[0]).toBe('April class fees: 1 reminder goes out on April 5');
  });

  describe('after the summer, in next year’s class', () => {
    const next = { start_date: '2027-09-05', end_date: '2028-06-20' };
    // Joined in December 2026, paid every month to June, moved to next year's class in August.
    const moved = (plan: string, extra: Row[] = []) => {
      const f = family(1, { plan: { next_billing_date: `${plan}-01` }, place: { season: next, created_at: '2026-12-10T08:00:00Z' }, offering: { season: next } });
      Object.assign(f.first, { paid_for_period: '2026-12' });
      const paid = ['2026-12', '2027-01', '2027-02', '2027-03', '2027-04', '2027-05', '2027-06'].map((m) => paidIn(m, 18000));
      return studio([f], {
        tables: {
          enrolment_month_balances: [...paid, ...extra],
          audit_log: [{ id: 'm', tenant_id: T, entity_type: 'engagement', entity_id: 'place-1', action: 'admin.student_moved_class', created_at: '2027-08-01T08:00:00Z', before_state: { offering_id: 'old-class' } }],
          offerings: [{ id: 'old-class', tenant_id: T, day_of_week: null, season: { start_date: '2026-10-01', end_date: '2027-06-20' } }],
        },
      }).service;
    };
    it('nobody is asked for the summer, and September is asked for once it comes', async () => {
      expect(await month(moved('2027-07'), '2027-07-01', '2027-08-31')).toEqual([]);
      expect((await month(moved('2027-07'), '2027-09-01', '2027-09-30'))[1]).toBe("Child1's Ballet 6 to 8: September is still open");
    });
    it('September’s money is written under July, where the plan stands, and still pays September', async () => {
      expect(await month(moved('2027-08', [paidIn('2027-07', 18000)]), '2027-09-01', '2027-09-30')).toEqual([]);
      expect(await month(moved('2027-08', [paidIn('2027-07', 18000)]), '2027-10-01', '2027-10-31')).not.toEqual([]);
      expect(await month(moved('2027-09', [paidIn('2027-07', 18000), paidIn('2027-08', 18000)]), '2027-10-01', '2027-10-31')).toEqual([]);
    });
  });

  it('a class given a term later: the months before it were real ones', async () => {
    const late = { start_date: '2027-03-01', end_date: '2027-06-30', created_at: '2027-02-20T08:00:00Z' };
    const f = family(1, { plan: { next_billing_date: '2027-02-01' }, place: { season: null, created_at: '2026-12-10T08:00:00Z' }, offering: { season: late } });
    Object.assign(f.first, { paid_for_period: '2026-12' });
    const { service } = studio([f], { tables: { enrolment_month_balances: [paidIn('2026-12', 18000), paidIn('2027-01', 18000)] } });
    expect((await month(service, '2027-03-01', '2027-03-31'))[1]).toBe("Child1's Ballet 6 to 8: February and March are still open");
  });

  it('several months paid at once: nobody is reminded for the ones it covers', async () => {
    const f = () => family(1, { plan: { last_attempt_at: '2027-01-02T08:00:00Z' } });
    const paid = { tables: { enrolment_month_balances: [paidIn('2027-01', 3 * 18000)] } };
    expect(await month(studio([f()], paid).service, '2027-02-01', '2027-02-28')).toEqual([]);
    expect(await month(studio([f()], paid).service, '2027-03-01', '2027-03-31')).toEqual([]);
    expect((await month(studio([f()], paid).service, '2027-04-01', '2027-04-30'))[0]).toBe('April class fees: 1 reminder goes out on April 5');
  });

  it('money given back is not paid ahead', async () => {
    const back = family(1);
    Object.assign(back.first, { paid_for_period: '2027-01', refund_amount_minor: 36000, status: 'partially_refunded' });
    expect(await month(studio([back], { tables: { enrolment_month_balances: [paidIn('2027-01', 54000)] } }).service, '2027-02-01', '2027-02-28')).toHaveLength(3);
  });

  it('a month half covered by what was paid above another says what is left of it', async () => {
    const { service } = studio([family(1)], { tables: { enrolment_month_balances: [paidIn('2027-01', 27000)] } });
    const { mail, deps } = inbox();
    await live(service, deps, '2027-02-01', '2027-02-05');
    expect(mail[1].body).toContain('The rest of February');
    expect(mail[1].body).toContain('₪90');
  });

  it('a one-off price for the month is what is asked for', async () => {
    const { service } = studio([family(1)], { tables: { billing_month_adjustments: [{ id: 'x', billing_schedule_id: 'plan-1', period: '2027-02', kind: 'one_off', amount_minor: 5000, note: 'two lessons' }] } });
    const { mail, deps } = inbox();
    await live(service, deps, '2027-02-01', '2027-02-05');
    expect(mail[1].body).toContain('₪50');
  });
});

describe('when something goes wrong', () => {
  it('a read that fails tells nobody anything, is reported, and the next studio still gets its turn', async () => {
    const { service, tables } = studio([family(1)]);
    tables.billing_schedules.unshift({ id: 'other', tenant_id: 'gone', status: 'active', attempt_count: 0, next_billing_date: '2027-02-01' });
    const from = (service as { from: (t: string) => Record<string, unknown> }).from;
    let broken = true;
    const flaky = {
      from: (table: string) => {
        const q = from(table);
        if (table === 'enrolment_month_balances' && broken) q.then = (r: (v: unknown) => unknown) => Promise.resolve({ data: null, error: { message: 'timeout' } }).then(r);
        return q;
      },
    } as never;
    const { mail, deps, problems } = inbox();
    vi.setSystemTime(Date.parse('2027-02-03T06:20:00Z'));
    const counts = await runMonthlyFeeReminders(flaky, '2027-02-03', deps);
    expect(mail).toEqual([]);
    expect(counts.failed).toBe(1);
    expect(problems).toHaveLength(1);
    broken = false;
    await runMonthlyFeeReminders(flaky, '2027-02-03', deps);
    expect(mail).toHaveLength(1);
  });

  it('one family whose email fails never stops the next, and is never sent twice', async () => {
    const { service, tables } = studio([family(1), family(2)]);
    const { mail, deps, problems } = inbox();
    const send = deps.sendRendered;
    deps.sendRendered = (async (m: { to: string }) => {
      if (m.to.startsWith('parent1')) throw new EmailResultUnknownError('mail server said nothing');
      return send(m as never);
    }) as unknown as MonthlyFeeDeps['sendRendered'];
    await live(service, deps, '2027-02-01', '2027-02-06');
    expect(mail.map((m) => m.to)).toEqual(['owner@example.test', 'parent2@example.test']);
    expect(problems).toHaveLength(1);
    expect(tables.notification_log.filter((r) => r.status === 'failed')).toHaveLength(1);
  });

  it('an email the mail service refused goes the next time, one that may have gone never does, a dead address is left', async () => {
    const { service } = studio([family(1), family(2), family(3)]);
    const { mail, deps } = inbox();
    const send = deps.sendRendered;
    const tries: string[] = [];
    deps.sendRendered = (async (m: { to: string }) => {
      const first = !tries.includes(m.to);
      tries.push(m.to);
      if (m.to.startsWith('parent1') && first) throw new Error('too many at once');
      if (m.to.startsWith('parent2')) throw new EmailResultUnknownError('no answer');
      if (m.to.startsWith('parent3')) throw new EmailBouncedError('no such address');
      return send(m as never);
    }) as unknown as MonthlyFeeDeps['sendRendered'];
    await live(service, deps, '2027-02-01', '2027-02-10');
    expect(mail.map((m) => m.to)).toEqual(['owner@example.test', 'parent1@example.test']);
    expect(tries.filter((t) => t !== 'parent1@example.test')).toEqual(['parent2@example.test', 'parent3@example.test']);
  });

  it('the studio’s email is tried again, and its families still hear a day after it at the earliest', async () => {
    const { service } = studio([family(1)]);
    const { mail, deps } = inbox();
    const send = deps.sendHtml;
    let day = '';
    const told: string[] = [];
    deps.sendHtml = (async (m: never) => {
      if (day < '2027-02-05') throw new EmailResultUnknownError('no answer');
      told.push(day);
      return send(m);
    }) as unknown as MonthlyFeeDeps['sendHtml'];
    const heard: string[] = [];
    let seen = 0;
    await live(service, deps, '2027-02-01', '2027-02-14', (d) => {
      if (mail.length > seen) heard.push(...mail.slice(seen).map((m) => `${day} ${m.to}`));
      seen = mail.length;
      day = d;
    });
    expect(told).toEqual(['2027-02-05']);
    expect(heard).toEqual(['2027-02-05 owner@example.test', '2027-02-07 parent1@example.test']);
  });

  it('a run that takes long leaves the rest for the next one', async () => {
    const { service } = studio([family(1), family(2)]);
    const { mail, deps } = inbox();
    await live(service, deps, '2027-02-01', '2027-02-04');
    const send = deps.sendRendered;
    deps.sendRendered = (async (m: never) => {
      vi.setSystemTime(Date.now() + 61_000);
      return send(m);
    }) as unknown as MonthlyFeeDeps['sendRendered'];
    vi.setSystemTime(Date.parse('2027-02-05T06:20:00Z'));
    expect(await runMonthlyFeeReminders(service, '2027-02-05', deps)).toMatchObject({ reminders: 1, later: 1 });
    expect(await runMonthlyFeeReminders(service, '2027-02-05', deps)).toMatchObject({ reminders: 1, later: 0 });
    expect(mail.map((m) => m.to)).toEqual(['owner@example.test', 'parent1@example.test', 'parent2@example.test']);
  });

  it('families wait when the studio could not be told', async () => {
    const { service } = studio([family(1)]);
    const { mail, deps } = inbox();
    deps.sendHtml = (async () => { throw new Error('no'); }) as unknown as MonthlyFeeDeps['sendHtml'];
    await live(service, deps, '2027-02-01', '2027-02-28');
    expect(mail).toEqual([]);
  });

  it('a card page that cannot be made still sends the email, with the studio’s ways to pay', async () => {
    const { service } = studio([family(1)], { tenant: { payment_provider: 'grow' } });
    const { mail, deps } = inbox();
    deps.payPage = async () => { throw new Error('provider down'); };
    await live(service, deps, '2027-02-01', '2027-02-05');
    expect(mail[1].body).toContain('Cash at the desk');
  });

  it('says a card is saved only when there is a card page', async () => {
    const { service } = studio([family(1)], { tenant: { payment_provider: 'grow' } });
    const { mail, deps } = inbox();
    deps.payPage = async () => 'https://pay.example.test/x';
    await live(service, deps, '2027-02-01', '2027-02-05');
    expect(mail[1].body).toContain('also saves the card');
    expect(mail[1].body).toContain('https://pay.example.test/x');
    expect(mail[1].body).toContain('Pay ₪180');
  });
});

describe('the studio’s own words', () => {
  it('keep the class, the month and the amount', () => {
    const own = ownDunningWords({ emailTexts: { monthly_reminder: { message: { en: 'Hi from us!', he: '' }, signoff: { en: '', he: '' } } }, key: 'monthly_reminder', language: 'en', locked: "February's fee for Ballet, ₪180, isn't paid yet." });
    expect(own?.ownMessage).toBe("Hi from us!\n\nFebruary's fee for Ballet, ₪180, isn't paid yet.");
  });
});

describe('Owed to you', () => {
  const owed = async (service: never, day: string, personId: string | null = null) => {
    vi.setSystemTime(Date.parse(`${day}T10:00:00Z`));
    return loadOwedItems(service, { tenantId: T, currency: 'ILS', personId });
  };
  it('shows the month from the 1st, with when the reminder goes and went', async () => {
    const { service } = studio([family(1)]);
    const { deps } = inbox();
    expect(await owed(service, '2027-01-31')).toEqual([]);
    expect(await owed(service, '2027-02-01')).toMatchObject([
      { key: 'monthly:place-1', kind: 'month_open', personId: 'child-1', amountMinor: 18000, since: '2027-02-01', periods: ['2027-02'], remindedOn: null, remindOn: '2027-02-05' },
    ]);
    await live(service, deps, '2027-02-01', '2027-02-05');
    expect(await owed(service, '2027-02-06')).toMatchObject([{ remindedOn: '2027-02-05', remindOn: '2027-02-15' }]);
    expect(await owed(service, '2027-02-06', 'somebody-else')).toEqual([]);
  });
  it('adds the months up, and gives what the oldest costs for recording', async () => {
    const { service } = studio([family(1, { plan: { next_billing_date: '2027-01-01', amount_minor: 15000 } })]);
    expect(await owed(service, '2027-02-20')).toMatchObject([{ amountMinor: 30000, oldestMinor: 15000, periods: ['2027-01', '2027-02'], since: '2027-01-01' }]);
  });
  it('a month paid in part shows once, with what is left', async () => {
    const { service } = studio([family(1)], {
      tables: { enrolment_month_balances: [{ tenant_id: T, engagement_id: 'place-1', period: '2027-02', due_minor: 18000, paid_minor: 10000, left_minor: 8000, first_paid_at: '2027-02-02', engagement: { id: 'place-1', person_id: 'child-1', status: 'active', person: { name: 'Child1 Levi' }, offering: { name: 'Ballet 6 to 8', currency: 'ILS' } } }] },
    });
    const items = await owed(service, '2027-02-03');
    expect(items).toMatchObject([{ kind: 'month_part', amountMinor: 8000 }]);
    const { mail, deps } = inbox();
    await live(service, deps, '2027-02-01', '2027-02-05');
    expect(mail[1].body).toContain('The rest of February');
    expect(mail[1].body).toContain('₪80');
  });
  it('a month paid in part and money paid above another month show one amount', async () => {
    const row = (period: string, paid: number) => ({ tenant_id: T, engagement_id: 'place-1', period, due_minor: 18000, paid_minor: paid, left_minor: Math.max(0, 18000 - paid), first_paid_at: '2027-02-02', engagement: { id: 'place-1', person_id: 'child-1', status: 'active', person: { name: 'Child1 Levi' }, offering: { name: 'Ballet 6 to 8', currency: 'ILS' } } });
    const { service } = studio([family(1)], { tables: { enrolment_month_balances: [row('2027-01', 21000), row('2027-02', 12000)] } });
    expect(await owed(service, '2027-02-03')).toMatchObject([{ kind: 'month_part', amountMinor: 3000 }]);
    const all = studio([family(1)], { tables: { enrolment_month_balances: [row('2027-01', 27000), row('2027-02', 12000)] } });
    expect(await owed(all.service, '2027-02-03')).toEqual([]);
  });
  it('a family charged by card shows only once the charge has passed the month by', async () => {
    const card = { tenant: { payment_provider: 'grow' }, tables: { payment_method_tokens: [{ id: 'c', billing_account_id: 'pays-1', provider: 'grow', revoked_at: null }] } };
    expect(await owed(studio([family(1)], card).service, '2027-02-03')).toEqual([]);
    expect(await owed(studio([family(1)], card).service, '2027-03-03')).toMatchObject([{ kind: 'month_open', periods: ['2027-02', '2027-03'], remindOn: null }]);
  });
  it('says no date when the reminders are off', async () => {
    const { service } = studio([family(1)], { tables: { tenant_automatic_emails: [{ tenant_id: T, email_key: 'monthly_reminder', enabled: false, month_days: null }] } });
    expect(await owed(service, '2027-02-01')).toMatchObject([{ remindOn: null }]);
  });
});

describe('who the reminder goes to', () => {
  it('is the same person every other enrolment email goes to', async () => {
    const people = [
      { id: 'grown-up', tenant_id: T, name: 'Dana', email: ' Dana@Example.test ', account_id: null, user_profile_id: null },
      { id: 'signed-in', tenant_id: T, name: 'Ori', email: null, account_id: 'h1', user_profile_id: 'u1' },
      { id: 'child', tenant_id: T, name: 'Noa', email: null, account_id: 'h1', user_profile_id: null },
      { id: 'mum', tenant_id: T, name: 'Tal', email: 'tal@example.test', account_id: 'h1', user_profile_id: null },
      { id: 'child-2', tenant_id: T, name: 'Noa', email: null, account_id: 'h2', user_profile_id: null },
      { id: 'dad', tenant_id: T, name: 'Dana', email: '', account_id: 'h2', user_profile_id: 'u2' },
      { id: 'nobody', tenant_id: T, name: 'Ori', email: null, account_id: 'h3', user_profile_id: null },
      { id: 'other-studio', tenant_id: 'else', name: 'X', email: 'x@example.test', account_id: null, user_profile_id: null },
    ];
    const { service } = makeGrowFakeService({
      tables: {
        people,
        user_profiles: [{ id: 'u1', email: 'ori@example.test' }, { id: 'u2', email: 'gil@example.test' }],
        account_members: [{ id: 'm1', tenant_id: T, account_id: 'h1', person_id: 'mum', role: 'account_holder' }, { id: 'm2', tenant_id: T, account_id: 'h2', person_id: 'dad', role: 'account_holder' }],
        contact_preferences: [],
      },
    });
    const found = await monthlyFeeRecipients(service, T, people.map((p) => p.id));
    for (const p of people) expect(found.get(p.id) ?? null, p.id).toEqual(await resolveEnrolmentNotificationRecipient(service, T, p.id));
    expect([...found.keys()]).toHaveLength(6);
  });
});
