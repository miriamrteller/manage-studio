/**
 * OpalSwift's how-to emails to its studios (owner, 29 Dec 2026): the day each studio gets one, the
 * email itself, and the hourly job that sends it once. All names and addresses are made up.
 */
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { EmailBouncedError, EmailResultUnknownError } from '../../../../supabase/functions/_shared/email-client';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  nextStudioEmailDay,
  OPEN_STUDIOS_DAY,
  STUDIO_EMAIL_DEFAULTS,
  studioEmailSettings,
  studioEmailState,
  studioTipEmail,
  type StudioEmailFacts,
} from '@shared/studioTips';
import { SUPPORTED_LANGUAGES } from '@shared/i18n/languages';
import { runStudioTips, STUDIO_TIPS_FROM } from '../../../../supabase/functions/_shared/studio-tips.ts';
import { isUnsubscribePayload } from '../../../../supabase/functions/_shared/unsubscribe-token.ts';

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
  ...over,
});
const setting = STUDIO_EMAIL_DEFAULTS.lead_forms;
/** Israel is two hours ahead of UTC in January. */
const at = (day: string, hour: number) => new Date(`${day}T${String(hour - 2).padStart(2, '0')}:05:00Z`);
const state = (over: Partial<StudioEmailFacts>, now: Date) => studioEmailState('lead_forms', setting, studio(over), now);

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
    expect(new Date(`${OPEN_STUDIOS_DAY}T12:00:00Z`).getUTCDay()).toBe(1);
    const open = { joined_at: '2026-10-01T10:00:00Z', shared_lead: true };
    expect(state(open, at('2026-12-31', 10))).toEqual({ state: 'waiting', day: OPEN_STUDIOS_DAY });
    expect(state(open, at(OPEN_STUDIOS_DAY, 8))).toEqual({ state: 'waiting', day: OPEN_STUDIOS_DAY });
    expect(state(open, at(OPEN_STUDIOS_DAY, 9))).toEqual({ state: 'due', day: OPEN_STUDIOS_DAY });
    expect(state({ ...open, sent: { lead_forms: '2027-01-04T07:05:00Z' } }, at('2027-01-05', 9))).toEqual({ state: 'sent', day: OPEN_STUDIOS_DAY });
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
  const email = (lang: (typeof SUPPORTED_LANGUAGES)[number], recipientName: string | null = 'Dana Levi') =>
    studioTipEmail({ tip: 'lead_forms', lang, recipientName, baseUrl: 'https://lens.opalswift.com', stopUrl: 'https://lens.opalswift.com/unsubscribe/tok' });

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

  it('says hi without a name, and a name can\'t add markup', () => {
    expect(email('en', null).text.startsWith('Hi :)')).toBe(true);
    expect(email('en', '<b>x</b>').html).toContain('&lt;b&gt;x&lt;/b&gt;');
  });
});

describe('the hourly job', () => {
  beforeAll(() => vi.stubGlobal('Deno', { env: { get: (k: string) => (k === 'APP_ROOT_DOMAIN' ? 'opalswift.com' : undefined) } }));

  /** The database: settings, studios and the emails written down as sent. */
  function database(studios: StudioEmailFacts[]) {
    const sent = new Set<string>();
    const outcomes: string[] = [];
    const service = {
      rpc: async () => ({ data: studios, error: null }),
      from: (table: string) => ({
        select: async () => ({ data: [], error: null }),
        insert: async (row: { tenant_id: string; tip: string }) => {
          expect(table).toBe('platform_studio_email_sends');
          const key = `${row.tenant_id}:${row.tip}`;
          if (sent.has(key)) return { error: { code: '23505', message: 'duplicate' } };
          sent.add(key);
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
  const run = (service: SupabaseClient, send: ReturnType<typeof vi.fn>, now = at('2027-01-13', 9)) =>
    runStudioTips(service as never, { now: () => now, send: send as never, stopToken: async (_s, id) => `stop-${id}` });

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
    expect([...sent]).toEqual(['t-2:lead_forms']);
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
    expect([...sent]).toEqual(['t-1:lead_forms']);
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
