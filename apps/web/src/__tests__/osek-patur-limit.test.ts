/**
 * The osek patur limit (owner, 31 Dec 2026): how close a studio is, at what pace, when it is warned,
 * and the one email a year at 70%. All studios, names and amounts are made up.
 * Run: pnpm -C apps/web test osek-patur-limit.test.ts
 */
import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  isOsekPaturStudio,
  OSEK_PATUR_LIMITS,
  OSEK_PATUR_SOURCES,
  osekPaturEmailDue,
  osekPaturHidden,
  osekPaturLimit,
  osekPaturOwed,
  osekPaturState,
  osekPaturTitle,
  type OsekPaturYear,
} from '@shared/osekPatur';
import { osekPaturEmail } from '@shared/osekPaturEmail';
import { SUPPORTED_LANGUAGES } from '@shared/i18n/languages';
import type { StudioEmailFacts } from '@shared/studioTips';
import { EmailBouncedError, EmailResultUnknownError } from '../../../../supabase/functions/_shared/email-client';
import { runOsekPaturEmails } from '../../../../supabase/functions/_shared/osek-patur-emails.ts';
import { isUnsubscribePayload } from '../../../../supabase/functions/_shared/unsubscribe-token.ts';

const LIMIT = 12_283_300;
const shekels = (...amounts: number[]) => amounts.map((a) => a * 100);
const year = (over: Partial<OsekPaturYear> = {}): OsekPaturYear => ({
  today: '2026-06-18',
  months: shekels(14_000, 15_000, 17_000, 14_000, 17_500, 10_900), // 88,400
  elsewhereMinor: 0,
  ...over,
});
/** The same amount every month up to `today`, the last month in part. */
const steady = (perMonth: number, today: string) => {
  const month = Number(today.slice(5, 7));
  const days = new Date(Date.UTC(2026, month, 0)).getUTCDate();
  return year({ today, months: Array.from({ length: month }, (_, i) => Math.round(perMonth * 100 * (i + 1 < month ? 1 : Number(today.slice(8)) / days))) });
};

describe('the limit', () => {
  it('is the Tax Authority\'s own number for 2026, with the day it was read', () => {
    expect(osekPaturLimit(2026)).toEqual({ year: 2026, limitMinor: LIMIT, checkedOn: expect.stringMatching(/^2026-12-/) });
    expect(OSEK_PATUR_SOURCES.limit).toMatch(/^https:\/\/www\.gov\.il\//);
  });

  it('a year with no number yet uses the last one, and says which year it is of', () => {
    const last = OSEK_PATUR_LIMITS[OSEK_PATUR_LIMITS.length - 1];
    const s = osekPaturState(year({ today: '2099-01-05', months: [0] }));
    expect([s.year, s.limitYear, s.limitMinor]).toEqual([2099, last.year, last.limitMinor]);
    expect(osekPaturState(year()).limitYear).toBe(2026);
  });

  it('is only for an osek patur that works in shekels', () => {
    expect(isOsekPaturStudio('osek_patur', 'ILS')).toBe(true);
    for (const status of ['osek_murshe', 'company', 'not_registered', null]) expect(isOsekPaturStudio(status, 'ILS')).toBe(false);
    expect(isOsekPaturStudio('osek_patur', 'GBP')).toBe(false);
  });
});

describe('the pace', () => {
  it('the approved example: 88,400 by 18 June passes the limit in August', () => {
    const s = osekPaturState(year());
    expect([s.totalMinor, s.leftMinor, s.percent, s.step]).toEqual([8_840_000, 3_443_300, 71, 'close']);
    expect(s.pace).toMatchObject({ fromMonth: 1, passesInMonth: 8 });
    expect(osekPaturTitle(s)).toBe('pace');
  });

  it('the bars add up month by month, and the first one over the limit is the month named', () => {
    const s = osekPaturState(year());
    expect(s.months.map((m) => m.receivedMinor)).toEqual([...shekels(14_000, 29_000, 46_000, 60_000, 77_500, 88_400), ...Array(6).fill(null)]);
    expect(s.months.slice(0, 5).every((m) => m.paceMinor === null)).toBe(true);
    const over = s.months.find((m) => (m.paceMinor ?? m.receivedMinor ?? 0) > LIMIT);
    expect(over?.month).toBe(s.passesInMonth);
    expect(s.months[11].paceMinor).toBe(s.pace?.yearEndMinor);
  });

  it('is an average of the days so far, whatever the day', () => {
    // 365 shekels a day all year: every day gives the same year end.
    for (const today of ['2026-03-01', '2026-06-18', '2026-09-30', '2026-12-31']) {
      const day = Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse('2026-01-01T00:00:00Z')) / 86_400_000) + 1;
      expect(osekPaturState(year({ today, months: [day * 36_500] })).pace?.yearEndMinor).toBe(365 * 36_500);
    }
  });

  it('names no month when the year would end under the limit, or exactly at it', () => {
    expect(osekPaturState(steady(8_000, '2026-06-18'))).toMatchObject({ step: 'calm', passesInMonth: null });
    expect(osekPaturState(year({ today: '2026-12-31', months: [LIMIT] }))).toMatchObject({ step: 'soon', leftMinor: 0, percent: 100, passesInMonth: null });
  });

  it('says nothing about the year in its first two months', () => {
    const feb = osekPaturState(year({ today: '2026-02-28', months: shekels(20_000, 20_000) }));
    expect(feb.pace).toBeNull();
    expect(feb.months.every((m) => m.paceMinor === null)).toBe(true);
    expect(osekPaturState(year({ today: '2026-03-01', months: shekels(20_000, 20_000, 0) })).pace).not.toBeNull();
    expect(osekPaturState(year({ today: '2026-06-18', months: [0, 0, 0, 0, 0, 0] })).pace).toBeNull();
  });

  it('a studio that started in July is measured from July, so it is warned in time', () => {
    const started = year({ today: '2026-10-01', months: shekels(0, 0, 0, 0, 0, 0, 20_000, 20_000, 20_000, 0) });
    expect(osekPaturState(started)).toMatchObject({ pace: { fromMonth: 7, passesInMonth: null }, step: 'calm' });
    const faster = year({ today: '2026-10-01', months: shekels(0, 0, 0, 0, 0, 0, 25_000, 25_000, 25_000, 0) });
    expect(osekPaturState(faster)).toMatchObject({ pace: { fromMonth: 7, passesInMonth: 11 }, step: 'close' });
    expect(osekPaturState(year({ today: '2026-08-30', months: [0, 0, 0, 0, 0, 0, 4_000_000, 4_000_000] })).pace).toBeNull();
  });

  it('money from elsewhere counts, spread over the year so far', () => {
    const s = osekPaturState(year({ months: shekels(0, 0, 0, 0, 0, 0), elsewhereMinor: 8_840_000 }));
    expect(s).toMatchObject({ totalMinor: 8_840_000, step: 'close', pace: { fromMonth: 1 } });
    expect(s.months[5].receivedMinor).toBe(8_840_000);
    expect(s.months[0].receivedMinor).toBe(Math.round((8_840_000 * 31) / 169));
  });

  it('adding a little from elsewhere never slows a pace that was right (second look, 31 Dec 2026)', () => {
    const july = { today: '2026-10-01', months: shekels(0, 0, 0, 0, 0, 0, 25_000, 25_000, 25_000, 0) };
    for (const elsewhereMinor of [0, 100, 500_000]) {
      expect(osekPaturState(year({ ...july, elsewhereMinor })), String(elsewhereMinor)).toMatchObject({ step: 'close', pace: { fromMonth: 7, passesInMonth: 11 } });
    }
  });

  it('a studio that joined in September: what it was paid before counts, and its pace isn\'t doubled', () => {
    // 10,000 a month all year: January to August elsewhere, then here.
    const joined = year({ today: '2026-11-30', months: shekels(0, 0, 0, 0, 0, 0, 0, 0, 10_000, 10_000, 10_000), elsewhereMinor: 8_000_000 });
    const s = osekPaturState(joined);
    expect(s).toMatchObject({ totalMinor: 11_000_000, passesInMonth: null });
    expect(Math.abs((s.pace?.yearEndMinor ?? 0) - 12_000_000)).toBeLessThan(50_000);
  });

  it('what clients owe counts only when it can be paid this year, in shekels', () => {
    const owed = [
      { amountMinor: 1_000, currency: 'ILS', dueDate: null },
      { amountMinor: 20_000, currency: 'ILS', dueDate: '2026-12-31' },
      { amountMinor: 300_000, currency: 'ILS', dueDate: '2027-01-01' },
      { amountMinor: 4_000_000, currency: 'USD', dueDate: null },
    ];
    expect(osekPaturOwed(owed, 2026)).toBe(21_000);
  });

  it('money given back for last year never shows a year below zero', () => {
    expect(osekPaturState(year({ today: '2026-01-10', months: [-40_000] }))).toMatchObject({ totalMinor: 0, leftMinor: LIMIT, percent: 0, step: 'calm' });
  });

  it('a leap year has its extra day', () => {
    const s = osekPaturState(year({ today: '2028-06-30', months: [18_200] })); // day 182 of 366
    expect(s.pace?.yearEndMinor).toBe(36_600);
  });
});

describe('when it warns', () => {
  const at = (totalMinor: number, over: Partial<OsekPaturYear> = {}) => osekPaturState(year({ today: '2026-02-10', months: [totalMinor], ...over })).step;

  it('at 70%, at 90% and once over, to the agora', () => {
    const seventy = Math.ceil(LIMIT * 0.7);
    const ninety = Math.ceil(LIMIT * 0.9);
    expect([at(seventy - 1), at(seventy), at(ninety - 1), at(ninety), at(LIMIT), at(LIMIT + 1)]).toEqual(['calm', 'close', 'close', 'soon', 'soon', 'over']);
  });

  it('earlier when the pace passes the limit within 3 months', () => {
    // 20,000 a month passes in the first days of July.
    expect(osekPaturState(steady(20_000, '2026-03-31'))).toMatchObject({ step: 'calm', passesInMonth: 7 });
    expect(osekPaturState(steady(20_000, '2026-04-10'))).toMatchObject({ step: 'close', passesInMonth: 7, percent: 54 });
  });

  it('when what clients owe would take the studio over', () => {
    expect(at(10_000_000, { owedMinor: LIMIT - 10_000_000 })).toBe('close');
    expect(at(10_000_000, { owedMinor: LIMIT - 10_000_000 + 1 })).toBe('soon');
  });

  it('past 70% late in the year, with a pace that stays under, says close and no month', () => {
    const s = osekPaturState(steady(9_000, '2026-11-15'));
    expect([s.step, s.passesInMonth, osekPaturTitle(s)]).toEqual(['close', null, 'close']);
  });

  it('once over, names the month it happened', () => {
    const s = osekPaturState(year({ months: shekels(50_000, 50_000, 30_000, 10_000, 0, 0) }));
    expect([s.step, s.passesInMonth, osekPaturTitle(s)]).toEqual(['over', 3, 'over']);
  });

  it('hiding one hides the quieter ones, and a louder one shows again', () => {
    expect(osekPaturHidden('close', 'close')).toBe(true);
    expect(osekPaturHidden('close', 'soon')).toBe(true);
    expect(osekPaturHidden('soon', 'close')).toBe(false);
    expect(osekPaturHidden('over', 'soon')).toBe(false);
    expect(osekPaturHidden('close', null)).toBe(false);
  });

  it('gives a steady studio at least 6 weeks, whatever it earns up to 350,000 a year', () => {
    for (const perMonth of [11_000, 12_000, 15_000, 20_000, 29_000]) {
      let warned: string | null = null;
      let passed: string | null = null;
      for (let d = Date.parse('2026-01-01T12:00:00Z'); !passed && d < Date.parse('2027-01-01T00:00:00Z'); d += 86_400_000) {
        const today = new Date(d).toISOString().slice(0, 10);
        const { step } = osekPaturState(steady(perMonth, today));
        if (step !== 'calm') warned ??= today;
        if (step === 'over') passed = today;
      }
      expect(Date.parse(passed!) - Date.parse(warned!), `${perMonth} a month`).toBeGreaterThanOrEqual(42 * 86_400_000);
    }
  });
});

describe('the email', () => {
  const build = (lang: (typeof SUPPORTED_LANGUAGES)[number], input = year(), recipientName: string | null = 'Dana Levi') =>
    osekPaturEmail({ state: osekPaturState(input), lang, recipientName, baseUrl: 'https://lens.opalswift.com', stopUrl: 'https://lens.opalswift.com/unsubscribe/tok' });
  const kinds: [string, OsekPaturYear][] = [
    ['with a pace', year()],
    ['without one', year({ today: '2026-02-10', months: [9_000_000] })],
    ['already over', year({ months: [13_000_000] })],
    ['with last year\'s limit', year({ today: '2099-02-10', months: [9_000_000] })],
  ];

  it.each(SUPPORTED_LANGUAGES.flatMap((lang) => kinds.map(([name, input]) => [lang, name, input] as const)))('%s, %s: nothing left unfilled, and it can be stopped', (lang, _name, input) => {
    const { subject, html, text } = build(lang, input);
    for (const part of [subject, html, text]) expect(part).not.toMatch(/osek_patur_email|undefined|NaN|\{\w+\}|\*\*|\]\(/);
    const links = [...html.matchAll(/href="([^"]+)"/g)].map((m) => m[1]);
    expect(links).toEqual(expect.arrayContaining(['https://lens.opalswift.com/admin/finance', 'https://lens.opalswift.com/admin/settings?tab=legal', 'https://lens.opalswift.com/unsubscribe/tok', OSEK_PATUR_SOURCES.law]));
    for (const link of links) expect(text).toContain(link);
    expect(html).toContain(`dir="${lang === 'he' ? 'rtl' : 'ltr'}"`);
    expect(text).toContain('Dana');
    expect(text).not.toContain('Levi');
  });

  it('says what was received, of which limit, and the month at this pace', () => {
    const { subject, text } = build('en');
    expect(subject).toBe("You've reached 71% of the osek patur limit");
    expect(text).toMatch(/received ₪88,400 this year, before expenses\. That's 71% of the 2026 osek patur limit, ₪122,833\./);
    expect(text).toContain("At this pace, you'll need to be an osek murshe by August.");
    expect(text).toContain('two years in a row');
    expect(build('he').text).toContain('בקצב הזה, תצטרכו לעבור לעוסק מורשה עד אוגוסט.');
  });

  it('with no pace names no month; once over, says so instead', () => {
    expect(build('en', kinds[1][1]).text).not.toContain('At this pace');
    const over = build('en', kinds[2][1]);
    expect(over.subject).toBe("You've passed the osek patur limit");
    expect(over.text).toContain('Contact your accountant and the VAT office now.');
    expect(over.text).not.toContain('At this pace');
    expect(build('en', kinds[3][1]).text).toContain("We don't have the 2099 limit yet, so we're using the one for");
  });

  it('a name can\'t add markup, and none is fine', () => {
    expect(build('en', year(), '<b>x</b>').html).toContain('&lt;b&gt;x&lt;/b&gt;');
    expect(build('en', year(), null).text.startsWith('Hi,')).toBe(true);
  });

  it('is due from 70% exactly', () => {
    expect(osekPaturEmailDue({ totalMinor: 7_000, limitMinor: 10_000 })).toBe(true);
    expect(osekPaturEmailDue({ totalMinor: 6_999, limitMinor: 10_000 })).toBe(false);
  });
});

describe('the hourly job', () => {
  beforeAll(() => vi.stubGlobal('Deno', { env: { get: (k: string) => (k === 'APP_ROOT_DOMAIN' ? 'opalswift.com' : undefined) } }));

  const THURSDAY_10 = new Date('2026-06-18T07:05:00Z');
  const studio = (id: string, over: Partial<StudioEmailFacts> = {}) =>
    ({ tenant_id: id, name: 'Lens', subdomain: id, custom_domain: null, admin_email: `${id}@x.test`, admin_name: 'Dana Levi', language: 'en', is_open: true, ...over }) as StudioEmailFacts;
  function database(studios: StudioEmailFacts[], totals: Record<string, number>) {
    const sent = new Map<string, string>();
    const service = {
      rpc: (name: string) => ({
        order: () => ({
          range: async (from: number, to: number) => {
            const rows =
              name === 'studio_email_facts'
                ? studios
                : Object.entries(totals)
                    .filter(([id]) => !sent.has(`${id}:osek_patur_2026`))
                    .map(([tenant_id, total]) => ({ tenant_id, facts: { today: '2026-06-18', months: [total, 0, 0, 0, 0, 0], elsewhere_minor: 0 } }));
            return { error: null, data: rows.slice(from, to + 1) };
          },
        }),
      }),
      from: (table: string) => {
        expect(table).toBe('platform_studio_email_sends');
        const key = (row: { tenant_id: string; tip: string }) => `${row.tenant_id}:${row.tip}`;
        return {
          insert: async (row: { tenant_id: string; tip: string }) => {
            if (sent.has(key(row))) return { error: { code: '23505', message: 'duplicate' } };
            sent.set(key(row), 'sending');
            return { error: null };
          },
          update: ({ outcome }: { outcome: string }) => ({ match: async (row: { tenant_id: string; tip: string }) => (sent.set(key(row), outcome), { error: null }) }),
          delete: () => ({ match: async (row: { tenant_id: string; tip: string }) => (sent.delete(key(row)), { error: null }) }),
        };
      },
    } as unknown as SupabaseClient;
    return { service, sent };
  }
  const run = (service: SupabaseClient, send: ReturnType<typeof vi.fn>, now = THURSDAY_10) =>
    runOsekPaturEmails(service as never, { now: () => now, send: send as never, stopToken: async (_s, id) => `stop-${id}` });

  it('emails each studio at 70% once a year, from hello@, in its admin\'s language', async () => {
    const { service, sent } = database([studio('a'), studio('b'), studio('c', { language: 'he' })], { a: 8_840_000, b: 8_000_000, c: 12_283_301 });
    const send = vi.fn(async (_e: { to: string; from: string; subject: string; html: string }) => undefined);
    expect(await run(service, send)).toEqual({ sent: 2, failed: 0 });
    expect(send.mock.calls.map(([e]) => [e.to, e.from, e.subject])).toEqual([
      ['a@x.test', 'OpalSwift <hello@opalswift.com>', "You've reached 71% of the osek patur limit"],
      ['c@x.test', 'OpalSwift <hello@opalswift.com>', 'עברתם את תקרת עוסק פטור'],
    ]);
    expect(send.mock.calls[0][0].html).toContain('https://a.opalswift.com/unsubscribe/stop-a');
    expect([...sent]).toEqual([['a:osek_patur_2026', 'sent'], ['c:osek_patur_2026', 'sent']]);
    expect(await run(service, send)).toEqual({ sent: 0, failed: 0 });
  });

  it('two runs at once send it once', async () => {
    const { service } = database([studio('a')], { a: 9_000_000 });
    const send = vi.fn(async () => undefined);
    await Promise.all([run(service, send), run(service, send)]);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['at night', '2026-06-17T22:05:00Z'],
    ['on Friday evening', '2026-06-19T15:05:00Z'],
    ['on Shabbat', '2026-06-20T07:05:00Z'],
  ])('waits %s', async (_when, now) => {
    const { service } = database([studio('a')], { a: 9_000_000 });
    const send = vi.fn(async () => undefined);
    expect(await run(service, send, new Date(now))).toEqual({ sent: 0, failed: 0 });
    expect(send).not.toHaveBeenCalled();
  });

  it('reaches every studio, past the database\'s first page', async () => {
    const ids = Array.from({ length: 1001 }, (_, i) => `s${String(i).padStart(4, '0')}`);
    const { service } = database(ids.map((id) => studio(id)), { s1000: 9_000_000, ...Object.fromEntries(ids.slice(0, 1000).map((id) => [id, 0])) });
    const send = vi.fn(async (_e: { to: string }) => undefined);
    expect(await run(service, send)).toEqual({ sent: 1, failed: 0 });
    expect(send.mock.calls[0][0].to).toBe('s1000@x.test');
  });

  it('leaves out a studio that closed or has nobody to send it to', async () => {
    const { service, sent } = database([studio('a', { is_open: false }), studio('b', { admin_email: null })], { a: 9_000_000, b: 9_000_000 });
    const send = vi.fn(async () => undefined);
    expect(await run(service, send)).toEqual({ sent: 0, failed: 0 });
    expect(sent.size).toBe(0);
  });

  it('one that did not go is tried again next hour; the others still get theirs', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { service, sent } = database([studio('a'), studio('b')], { a: 9_000_000, b: 9_000_000 });
    const send = vi.fn(async () => undefined).mockRejectedValueOnce(new Error('down: a@x.test'));
    expect(await run(service, send)).toEqual({ sent: 1, failed: 1 });
    expect([...sent.keys()]).toEqual(['b:osek_patur_2026']);
    expect(await run(service, send)).toEqual({ sent: 1, failed: 0 });
  });

  it.each([
    ['no answer came', new EmailResultUnknownError('timed out'), 'unknown'],
    ['the address takes no email', new EmailBouncedError('bounced: a@x.test'), 'bounced'],
  ])('is never sent again when %s, and the log has no address', async (_why, problem, outcome) => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    log.mockClear();
    const { service, sent } = database([studio('a')], { a: 9_000_000 });
    const send = vi.fn(async () => undefined).mockRejectedValueOnce(problem);
    await run(service, send);
    expect([...sent]).toEqual([['a:osek_patur_2026', outcome]]);
    await run(service, send);
    expect(send).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(log.mock.calls)).not.toContain('a@x.test');
  });

  it('a read that fails sends nothing and says so', async () => {
    const service = { rpc: () => ({ order: () => ({ range: async () => ({ data: null, error: new Error('down') }) }) }) } as unknown as SupabaseClient;
    const send = vi.fn(async () => undefined);
    await expect(run(service, send)).rejects.toThrow('down');
    expect(send).not.toHaveBeenCalled();
  });

  it('its stop link names the studio only', () => {
    const tid = '11111111-1111-4111-8111-111111111111';
    expect(isUnsubscribePayload({ v: 1, tid, ch: 'osek_patur' })).toBe(true);
    expect(isUnsubscribePayload({ v: 1, tid, pid: tid, ch: 'osek_patur' })).toBe(false);
  });
});
