/**
 * OpalSwift's how-to emails to its studios (owner, 29 Dec 2026): the day each studio gets one, the
 * email itself, and the hourly job that sends it once. All names and addresses are made up.
 */
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { EmailBouncedError, EmailResultUnknownError } from '../../../../supabase/functions/_shared/email-client';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  nextStudioEmailDay,
  OPEN_STUDIOS_DAYS,
  STUDIO_EMAIL_DEFAULTS,
  studioEmailSettings,
  studioEmailState,
  setupStepsLeft,
  STUDIO_TIPS,
  studioTipsInOrder,
  type StudioEmailFacts,
  type StudioSetupRow,
  type StudioTip,
} from '@shared/studioTips';
import { EXAMPLE_STEPS_LEFT, studioTipEmail } from '@shared/studioTipEmail';
import { ROW_MINUTES, setupRowPath, type SetupRowId } from '@shared/setupChecklist';
import { IMPORT_FROM_SETUP_PATH } from '@/lib/importPath';
import { PAY_WAYS_SETTINGS_PATH } from '@/features/settings/lib/settingsPaths';
import { managePackagesPath } from '@/features/classes/lib/managePackagesPath';
import { HELP_TOPICS } from '@/features/help/helpTopics';
import en from '@/i18n/en.json';
import he from '@/i18n/he.json';
import { copy } from '@shared/i18n/copy';
import { SUPPORTED_LANGUAGES } from '@shared/i18n/languages';
import { runStudioTips, STUDIO_TIPS_FROM } from '../../../../supabase/functions/_shared/studio-tips.ts';
import { isUnsubscribePayload } from '../../../../supabase/functions/_shared/unsubscribe-token.ts';

const SETUP: StudioSetupRow = {
  skin: 'photographer', payment_flow: 'project', teaches_classes: false, client_booking: false, first: null, skipped: [], has_logo: false, clients: 0, money_imports: 0,
  levels: 0, seasons: 0, offerings: 0, enrolments: 0, leads: 0, quotes: 0, legal_published: false, online_payments: false, pay_words: false, payments_connected: false, cards_asked: false, plan_first_paid_at: null,
};
const studio = (over: Partial<StudioEmailFacts> = {}): StudioEmailFacts => ({
  tenant_id: 't-1',
  name: 'Lens',
  subdomain: 'lens',
  custom_domain: null,
  joined_at: '2027-01-10T10:00:00Z', // a Sunday
  admin_email: 'dana@lens.test',
  admin_name: 'Dana Levi',
  language: 'en',
  tips_on: true,
  is_open: true,
  shared_lead: false,
  sent: {},
  not_delivered: {},
  setup: SETUP,
  ...over,
});
const setting = STUDIO_EMAIL_DEFAULTS.lead_forms;
/** Israel is two hours ahead of UTC in January. */
const at = (day: string, hour: number) => new Date(`${day}T${String(hour - 2).padStart(2, '0')}:05:00Z`);
const state = (over: Partial<StudioEmailFacts>, now: Date, tip: StudioTip = 'lead_forms') =>
  studioEmailState(tip, STUDIO_EMAIL_DEFAULTS[tip], studio(over), now);

describe('when a studio gets the lead forms email', () => {
  it('goes 3 days after joining, from 9 in the morning', () => {
    expect(state({}, at('2027-01-12', 12))).toEqual({ state: 'waiting', day: '2027-01-13' });
    expect(state({}, at('2027-01-13', 8))).toEqual({ state: 'waiting', day: '2027-01-13' });
    expect(state({}, at('2027-01-13', 9))).toEqual({ state: 'due', day: '2027-01-13' });
    expect(state({}, at('2027-01-13', 21))).toEqual({ state: 'waiting', day: '2027-01-14' });
  });

  it('waits for the next working day when its day is Shabbat or a holiday', () => {
    const joined = { joined_at: '2027-01-13T10:00:00Z' }; // Wednesday, so its day is Saturday 16
    expect(state(joined, at('2027-01-16', 12))).toEqual({ state: 'waiting', day: '2027-01-17' });
    expect(state(joined, at('2027-01-17', 9))).toEqual({ state: 'due', day: '2027-01-17' });
    expect(nextStudioEmailDay('2027-04-22')).not.toBe('2027-04-22'); // first day of Pesach 5787
  });

  it('studios already open get it once on Monday, January 4, even with a lead from a shared link', () => {
    expect(new Date(`${OPEN_STUDIOS_DAYS.lead_forms}T12:00:00Z`).getUTCDay()).toBe(1);
    const open = { joined_at: '2026-10-01T10:00:00Z', shared_lead: true };
    expect(state(open, at('2026-12-31', 10))).toEqual({ state: 'waiting', day: OPEN_STUDIOS_DAYS.lead_forms });
    expect(state(open, at(OPEN_STUDIOS_DAYS.lead_forms, 8))).toEqual({ state: 'waiting', day: OPEN_STUDIOS_DAYS.lead_forms });
    expect(state(open, at(OPEN_STUDIOS_DAYS.lead_forms, 9))).toEqual({ state: 'due', day: OPEN_STUDIOS_DAYS.lead_forms });
    expect(state({ ...open, sent: { lead_forms: '2027-01-04T07:05:00Z' } }, at('2027-01-05', 9))).toEqual({ state: 'sent', day: OPEN_STUDIOS_DAYS.lead_forms });
    const ended = (how: string) => state({ ...open, sent: { lead_forms: '2027-01-04T07:05:00Z' }, not_delivered: { lead_forms: how } }, at('2027-01-05', 9)).state;
    expect([ended('bounced'), ended('unknown'), ended('sending')]).toEqual(['bounced', 'unsure', 'unsure']);
  });

  it.each([
    ['a lead already came from a shared link', { shared_lead: true }, 'already_done'],
    ['the studio switched tips off', { tips_on: false }, 'studio_off'],
    ['nobody to send it to', { admin_email: null }, 'no_admin'],
    ['the trial or plan ended', { is_open: false }, 'not_open'],
  ])('is not sent when %s', (_why, over, expected) => {
    expect(state(over, at('2027-01-13', 10)).state).toBe(expected);
  });

  it('is not sent more than a week late, or while the owner has it off', () => {
    expect(state({}, at('2027-01-20', 10)).state).toBe('due');
    expect(state({}, at('2027-01-21', 10)).state).toBe('late');
    expect(studioEmailState('lead_forms', { ...setting, enabled: false }, studio(), at('2027-01-13', 10)).state).toBe('off');
  });

  it('the set: Excel on day 1, lead forms on day 3, what is left on day 7; each skipped once done', () => {
    const joined = { joined_at: '2027-01-11T10:00:00Z' }; // a Monday
    const days = (['excel_import', 'lead_forms', 'setup_left'] as const).map((tip) => state(joined, at('2027-01-11', 12), tip));
    expect(days).toEqual(['2027-01-12', '2027-01-14', '2027-01-18'].map((day) => ({ state: 'waiting', day })));
    expect(state({ ...joined, setup: { ...SETUP, clients: 3 } }, at('2027-01-12', 9), 'excel_import').state).toBe('already_done');
    const all = { ...SETUP, has_logo: true, clients: 1, offerings: 1, pay_words: true, legal_published: true, leads: 1, quotes: 1 };
    expect(state({ ...joined, setup: all }, at('2027-01-18', 9), 'setup_left').state).toBe('already_done');
    // Skipped steps count as finished.
    expect(state({ ...joined, setup: { ...all, quotes: 0, skipped: ['first_quote'] } }, at('2027-01-18', 9), 'setup_left').state).toBe('already_done');
  });

  it('studios already open get one a week, and after lead forms only what they have not done', () => {
    const open = { joined_at: '2026-10-01T10:00:00Z' };
    const week = Object.values(OPEN_STUDIOS_DAYS).sort();
    expect(week).toEqual(['2027-01-04', '2027-01-11', '2027-01-18', '2027-01-25']);
    expect(week.map((d) => nextStudioEmailDay(d))).toEqual(week);
    expect(state(open, at('2027-01-04', 9), 'excel_import')).toEqual({ state: 'waiting', day: '2027-01-11' });
    expect(state({ ...open, setup: { ...SETUP, clients: 40 } }, at('2027-01-11', 9), 'excel_import').state).toBe('already_done');
  });

  it('"Get more leads" brings lead forms to day 1 and Excel to day 3', () => {
    const asked = { joined_at: '2027-01-11T10:00:00Z', setup: { ...SETUP, first: 'leads' } };
    expect(state(asked, at('2027-01-11', 12))).toEqual({ state: 'waiting', day: '2027-01-12' });
    expect(state(asked, at('2027-01-11', 12), 'excel_import')).toEqual({ state: 'waiting', day: '2027-01-14' });
  });

  it('card payments: the day after the first plan payment, skipped once connected, never before it starts', () => {
    const joined = { joined_at: '2027-02-01T10:00:00Z' };
    const card = (setup: Partial<StudioSetupRow>, now: Date, over: Partial<StudioEmailFacts> = {}) =>
      state({ ...joined, ...over, setup: { ...SETUP, ...setup } }, now, 'card_payments');
    expect(card({}, at('2027-02-10', 9)).state).toBe('not_paying');
    const paid = { plan_first_paid_at: '2027-02-15T08:00:00Z' }; // a Monday
    expect(card(paid, at('2027-02-15', 10))).toEqual({ state: 'waiting', day: '2027-02-16' });
    expect(card(paid, at('2027-02-16', 9)).state).toBe('due');
    expect(card({ ...paid, online_payments: true }, at('2027-02-16', 9)).state).toBe('due');
    expect(card({ ...paid, online_payments: true, payments_connected: true }, at('2027-02-16', 9)).state).toBe('already_done');
    // Cards through Takbull, on or on the way: the email is about YPay.
    expect(card({ ...paid, cards_asked: true }, at('2027-02-16', 9)).state).toBe('already_done');
    expect(card({ first: 'paid', cards_asked: true }, at('2027-02-02', 9)).state).toBe('already_done');
    // Paid before the email started: on its first day.
    expect(card({ plan_first_paid_at: '2026-12-20T08:00:00Z' }, at('2027-01-20', 9), { joined_at: '2026-10-01T10:00:00Z' })).toEqual({ state: 'waiting', day: '2027-01-25' });
  });

  it('"Get paid" brings card payments to day 1, Excel to day 3 and lead forms to day 5', () => {
    const asked = { joined_at: '2027-02-01T10:00:00Z', setup: { ...SETUP, first: 'paid' } }; // a Monday
    const now = at('2027-02-01', 12);
    expect(state(asked, now, 'card_payments')).toEqual({ state: 'waiting', day: '2027-02-02' });
    expect(state(asked, now, 'excel_import')).toEqual({ state: 'waiting', day: '2027-02-04' });
    // Day 5 is Shabbat.
    expect(state(asked, now)).toEqual({ state: 'waiting', day: '2027-02-07' });
    // Answered too late for day 1: it goes after the first plan payment instead.
    const later = { ...asked, setup: { ...asked.setup, plan_first_paid_at: '2027-03-01T08:00:00Z' } };
    expect(state(asked, at('2027-03-01', 12), 'card_payments').state).toBe('not_paying');
    expect(state(later, at('2027-03-01', 12), 'card_payments')).toEqual({ state: 'waiting', day: '2027-03-02' });
  });

  it('when several are due on one day, the ones its answer brings forward go first', () => {
    expect(studioTipsInOrder(null)).toEqual(['excel_import', 'lead_forms', 'setup_left', 'card_payments']);
    expect(studioTipsInOrder('leads')).toEqual(['lead_forms', 'excel_import', 'setup_left', 'card_payments']);
    expect(studioTipsInOrder('paid')).toEqual(['card_payments', 'excel_import', 'lead_forms', 'setup_left']);
  });

  it('an answer given after its own day still brings the email, by the usual day', () => {
    // Lead forms moved to day 14; the studio answers "Get more leads" on day 11.
    const asked = studio({ joined_at: '2027-01-11T10:00:00Z', setup: { ...SETUP, first: 'leads' } });
    const setting = { ...STUDIO_EMAIL_DEFAULTS.lead_forms, days: 14 };
    expect(studioEmailState('lead_forms', setting, asked, at('2027-01-22', 9))).toEqual({ state: 'waiting', day: '2027-01-25' });
    expect(studioEmailState('lead_forms', setting, asked, at('2027-02-03', 9)).state).toBe('late');
  });

  it('one email a day: a second one waits for the next working day', () => {
    const sent = { sent: { excel_import: '2027-01-13T07:05:00Z' } };
    expect(state(sent, at('2027-01-13', 10))).toEqual({ state: 'waiting', day: '2027-01-14' });
    expect(state(sent, at('2027-01-14', 9)).state).toBe('due');
  });

  it('what the owner saved replaces the defaults; an unknown email is left out', () => {
    expect(studioEmailSettings([])).toEqual(STUDIO_EMAIL_DEFAULTS);
    expect(
      studioEmailSettings([
        { tip: 'lead_forms', enabled: false, send_days: 5, send_hour: 11 },
        { tip: 'gone', enabled: true, send_days: 1, send_hour: 9 },
      ]),
    ).toEqual({ ...STUDIO_EMAIL_DEFAULTS, lead_forms: { enabled: false, days: 5, hour: 11 } });
  });
});

describe('the email', () => {
  const email = (lang: (typeof SUPPORTED_LANGUAGES)[number], recipientName: string | null = 'Dana Levi', tip: StudioTip = 'lead_forms', stepsLeft = EXAMPLE_STEPS_LEFT) =>
    studioTipEmail({ tip, stepsLeft, lang, recipientName, baseUrl: 'https://lens.opalswift.com', stopUrl: 'https://lens.opalswift.com/unsubscribe/tok' });

  it.each([...SUPPORTED_LANGUAGES])('%s: greets by first name, links to the studio\'s own pages and can be stopped', (lang) => {
    const { subject, html, text } = email(lang);
    expect(subject.length).toBeGreaterThan(10);
    for (const link of ['/inquire', '/admin/leads', '/admin/leads/get', '/unsubscribe/tok']) {
      expect(html).toContain(`href="https://lens.opalswift.com${link}"`);
      expect(text).toContain(`https://lens.opalswift.com${link}`);
    }
    for (const part of [html, text]) {
      expect(part).toContain('Dana');
      expect(part).not.toContain('Levi');
      // Nothing left unfilled: no key, {name}, ** or [words](page).
      expect(part).not.toMatch(/studio_tips\.|\{\w+\}|\*\*|\]\(/);
    }
    expect(html).toContain(`dir="${lang === 'he' ? 'rtl' : 'ltr'}"`);
  });

  const everyOne = SUPPORTED_LANGUAGES.flatMap((lang) => STUDIO_TIPS.map((tip) => [lang, tip] as const));
  it.each(everyOne)('%s %s: nothing is left unfilled, and only the studio\'s own pages are linked', (lang, tip) => {
    const { subject, html, text } = email(lang, 'Dana Levi', tip);
    for (const part of [subject, html, text]) expect(part).not.toMatch(/studio_tips|undefined|\{\w+\}|\*\*|\]\(/);
    const links = [...html.matchAll(/href="([^"]+)"/g)].map((m) => m[1]);
    expect(links.length).toBeGreaterThan(2);
    expect(links.filter((l) => !l.startsWith('https://lens.opalswift.com/'))).toEqual([]);
    expect(html).not.toMatch(/<(ol|ul)[^>]*><\/\1>/);
  });

  it('the Excel email opens the guide on the Help page', () => {
    expect(email('en', null, 'excel_import').html).toContain('/admin/help#help-import"');
    expect(email('en', null, 'card_payments').html).toContain('/admin/help#help-card_payments"');
    expect(HELP_TOPICS.map((x) => x.id)).toEqual(expect.arrayContaining(['import', 'card_payments']));
  });

  it('"What\'s left" lists the studio\'s own steps as its setup guide has them, five at most', () => {
    const left = setupStepsLeft({ ...SETUP, clients: 2, first: 'quotes', skipped: ['branding', 'legal'] });
    // Legal can't be skipped; what the studio chose comes first.
    expect(left.map((x) => x.key)).toEqual(['packages', 'first_quote', 'payments', 'legal_photographer', 'leads']);
    const { subject, text } = email('en', null, 'setup_left', left);
    expect(subject).toBe('5 steps left to finish your studio');
    expect(text).toContain('• Add your packages and prices (https://lens.opalswift.com/admin/bookings/packages): about 5 minutes');
    const more = email('en', null, 'setup_left', setupStepsLeft(SETUP));
    expect(more.subject).toBe('7 steps left to finish your studio');
    expect(more.text).toContain('And 2 more in your setup guide');
    expect(email('en', null, 'setup_left', left.slice(0, 1)).subject).toBe('1 step left to finish your studio');
    expect(email('he', null, 'setup_left', left.slice(0, 2)).subject).toBe('נשארו שני צעדים להשלמת הסטודיו');
  });

  it('the steps have the same words and pages as the setup guide on screen', () => {
    for (const [lang, screen] of [['en', en], ['he', he]] as const) {
      for (const [key, row] of Object.entries(screen.setup_guide.rows)) expect(copy(lang, `studio_tips.setup_left.rows.${key}`), key).toBe(row.title);
    }
    expect(setupRowPath('import')).toBe(IMPORT_FROM_SETUP_PATH);
    expect(setupRowPath('payments')).toBe(PAY_WAYS_SETTINGS_PATH);
    expect(setupRowPath('classes')).toBe(managePackagesPath(true));
    expect(setupRowPath('packages')).toBe(managePackagesPath(false));
    for (const id of Object.keys(ROW_MINUTES) as SetupRowId[]) expect(setupRowPath(id)).toMatch(/^\//);
  });

  it('says hi without a name, and a name can\'t add markup', () => {
    expect(email('en', null).text.startsWith('Hi :)')).toBe(true);
    expect(email('en', '<b>x</b>').html).toContain('&lt;b&gt;x&lt;/b&gt;');
  });
});

describe('the hourly job', () => {
  beforeAll(() => vi.stubGlobal('Deno', { env: { get: (k: string) => (k === 'APP_ROOT_DOMAIN' ? 'opalswift.com' : undefined) } }));

  let clock = at('2027-01-13', 9);
  /** The database: settings, studios and the emails written down as sent. */
  function database(studios: StudioEmailFacts[]) {
    const sent = new Map<string, string>();
    const outcomes: string[] = [];
    const service = {
      rpc: async () => ({
        data: studios.map((s) => ({
          ...s,
          sent: Object.fromEntries([...sent].filter(([key]) => key.startsWith(`${s.tenant_id}:`)).map(([key, when]) => [key.split(':')[1], when])),
        })),
        error: null,
      }),
      from: (table: string) => ({
        select: async () => ({ data: [], error: null }),
        insert: async (row: { tenant_id: string; tip: string }) => {
          expect(table).toBe('platform_studio_email_sends');
          const key = `${row.tenant_id}:${row.tip}`;
          if (sent.has(key)) return { error: { code: '23505', message: 'duplicate' } };
          sent.set(key, clock.toISOString());
          return { error: null };
        },
        update: ({ outcome }: { outcome: string }) => ({
          match: async (row: { tenant_id: string; tip: string }) => {
            outcomes.push(`${row.tenant_id}:${outcome}`);
            return { error: null };
          },
        }),
        delete: () => ({
          match: async (row: { tenant_id: string; tip: string }) => {
            sent.delete(`${row.tenant_id}:${row.tip}`);
            return { error: null };
          },
        }),
      }),
    } as unknown as SupabaseClient;
    return { service, sent, outcomes };
  }
  const run = (service: SupabaseClient, send: ReturnType<typeof vi.fn>, now = at('2027-01-13', 9)) => {
    clock = now;
    return runStudioTips(service as never, { now: () => now, send: send as never, stopToken: async (_s, id) => `stop-${id}` });
  };

  it('sends each studio whose time has come one email, from hello@, in the admin\'s language', async () => {
    const { service } = database([studio(), studio({ tenant_id: 't-2', admin_email: 'noa@two.test', subdomain: 'two', language: 'he' }), studio({ tenant_id: 't-3', tips_on: false })]);
    const send = vi.fn(async (_email: { to: string; from: string; replyTo: string; html: string }) => undefined);
    expect(await run(service, send)).toEqual({ sent: 2, failed: 0 });
    expect(send.mock.calls.map(([e]) => [e.to, e.from, e.replyTo])).toEqual([
      ['dana@lens.test', STUDIO_TIPS_FROM, 'hello@opalswift.com'],
      ['noa@two.test', STUDIO_TIPS_FROM, 'hello@opalswift.com'],
    ]);
    expect(send.mock.calls[1][0].html).toContain('lang="he"');
    expect(send.mock.calls[1][0].html).toContain('https://two.opalswift.com/unsubscribe/stop-t-2');
  });

  it('two emails due on the same day: one today, the other the next day', async () => {
    // Joined on a day that puts both on the day after Shabbat.
    const one = studio({ joined_at: '2027-01-14T10:00:00Z' });
    const { service } = database([one]);
    const send = vi.fn(async (_email: { subject: string }) => undefined);
    const day = (d: string) => run(service, send as never, at(d, 9));
    // Excel's day is Friday 15, held until Sunday 17; lead forms' day is Sunday 17.
    await day('2027-01-17');
    await day('2027-01-17');
    expect(send).toHaveBeenCalledTimes(1);
    await day('2027-01-18');
    expect(send.mock.calls.map(([e]) => e.subject)).toEqual(['Bring your Excel sheets into OpalSwift', 'Turn WhatsApp and Instagram messages into leads']);
  });

  it('two runs at once send it once', async () => {
    const { service } = database([studio()]);
    const send = vi.fn(async () => undefined);
    const [a, b] = await Promise.all([run(service, send), run(service, send)]);
    expect(a.sent + b.sent).toBe(1);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('an email that did not go is tried again the next hour, and the other studios still get theirs', async () => {
    const { service, sent } = database([studio(), studio({ tenant_id: 't-2', admin_email: 'noa@two.test' })]);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const send = vi.fn(async () => undefined).mockRejectedValueOnce(new Error('down'));
    expect(await run(service, send)).toEqual({ sent: 1, failed: 1 });
    expect([...sent.keys()]).toEqual(['t-2:excel_import']);
    expect(await run(service, send)).toEqual({ sent: 1, failed: 0 });
  });

  it.each([
    ['no answer came, so it may have gone', new EmailResultUnknownError('timed out'), 'unknown'],
    ['the address takes no email', new EmailBouncedError('bounced: dana@lens.test'), 'bounced'],
  ])('never sent again when %s, and the log has no address', async (_why, problem, outcome) => {
    const { service, sent, outcomes } = database([studio()]);
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    log.mockClear();
    const send = vi.fn(async () => undefined).mockRejectedValueOnce(problem);
    expect(await run(service, send)).toEqual({ sent: 0, failed: 1 });
    expect([...sent.keys()]).toEqual(['t-1:excel_import']);
    expect(outcomes).toEqual([`t-1:${outcome}`]);
    await run(service, send);
    expect(send).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(log.mock.calls)).not.toContain('dana@lens.test');
  });
});

describe('the stop link', () => {
  const TENANT = '11111111-1111-4111-8111-111111111111';
  it('names the studio only: a client\'s link can never switch tips off, or the other way round', () => {
    expect(isUnsubscribePayload({ v: 1, tid: TENANT, ch: 'studio_tips' })).toBe(true);
    expect(isUnsubscribePayload({ v: 1, tid: TENANT, lid: TENANT, ch: 'studio_tips' })).toBe(false);
    expect(isUnsubscribePayload({ v: 1, tid: 'x', ch: 'studio_tips' })).toBe(false);
    expect(isUnsubscribePayload({ v: 1, tid: TENANT, ch: 'email' })).toBe(false);
  });
});
