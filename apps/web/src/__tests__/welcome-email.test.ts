/**
 * The welcome email to the first studios from one link (owner, 1 Jan 2027): once to each studio with
 * a place, in its language, and never while it is switched off. Who gets a place is the database's
 * (supabase/tests/welcome-spots). All names and addresses are made up.
 */
import { describe, expect, it, vi } from 'vitest';
import { makeFakeSupabase } from '../test/fakeSupabase';
import { EmailBouncedError, EmailResultUnknownError } from '../../../../supabase/functions/_shared/email-client';
import { runWelcomeEmails } from '../../../../supabase/functions/_shared/welcome-email';
import { savedEmailIn } from '@shared/savedEmails';

const WORDS = { en: { subject: 'Hello', html: '<p>Hi</p>' }, he: { subject: 'שלום', html: '<p>היי</p>' } };
/** Sunday 3 January 2027, noon in Israel. */
const NOON = new Date('2027-01-03T10:00:00Z');

function world(opts: { enabled?: boolean; failRpc?: string } = {}) {
  const fake = makeFakeSupabase({
    platform_welcome_offer: [{ enabled: opts.enabled ?? true, email_id: 'e1' }],
    platform_saved_emails: [{ id: 'e1', words: WORDS }],
    platform_welcome_spots: [{ tenant_id: 't1' }, { tenant_id: 't2' }],
    platform_studio_email_sends: [],
  } as never);
  const sends = () => fake.db.tables.platform_studio_email_sends;
  const rpc = vi.fn(async (name: string) => {
    if (name === opts.failRpc) return { data: null, error: { message: 'down' } };
    if (name === 'give_welcome_spots') return { data: 2, error: null };
    return {
      data: [['t1', 'en'], ['t2', 'he'], ['t3', 'en']].map(([id, language]) => ({
        tenant_id: id, admin_email: `${id}@example.test`, language,
        sent: Object.fromEntries(sends().filter((r) => r.tenant_id === id).map((r) => [r.tip, '2027-01-03'])),
      })),
      error: null,
    };
  });
  (fake.client as { rpc: unknown }).rpc = rpc;
  const send = vi.fn(async (_m: { to: string; subject: string; html: string }) => ({ id: 'm' }));
  const run = (now = NOON) => runWelcomeEmails(fake.client as never, { now: () => now, send: send as never });
  return { run, send, rpc, sends };
}

describe('the welcome email', () => {
  it('goes once to each studio with a place, in its own language', async () => {
    const w = world();
    expect(await w.run()).toEqual({ given: 2, sent: 2, failed: 0 });
    expect(w.send.mock.calls.map(([m]) => [m.to, m.subject])).toEqual([['t1@example.test', 'Hello'], ['t2@example.test', 'שלום']]);
    expect(w.send.mock.calls[1][0].html).toContain('dir="rtl"');
    expect(w.sends().map((r) => r.outcome)).toEqual(['sent', 'sent']);
    expect((await w.run()).sent).toBe(0);
    expect(w.send).toHaveBeenCalledTimes(2);
  });

  it('switched off: no place and no email', async () => {
    const w = world({ enabled: false });
    expect(await w.run()).toEqual({ given: 0, sent: 0, failed: 0 });
    expect(w.rpc).not.toHaveBeenCalled();
  });

  it('on Shabbat and at night the place is given and the email waits', async () => {
    for (const now of ['2027-01-02T10:00:00Z', '2027-01-03T01:00:00Z', '2027-01-03T20:00:00Z']) {
      const w = world();
      expect(await w.run(new Date(now))).toEqual({ given: 2, sent: 0, failed: 0 });
      expect(w.send).not.toHaveBeenCalled();
    }
  });

  it('refused: tried again the next hour. Bounced or unknown: never again', async () => {
    const w = world();
    w.send.mockRejectedValueOnce(new Error('refused'));
    expect(await w.run()).toEqual({ given: 2, sent: 1, failed: 1 });
    expect((await w.run()).sent).toBe(1);
    for (const [error, outcome] of [[new EmailBouncedError('x'), 'bounced'], [new EmailResultUnknownError('x'), 'unknown']] as const) {
      const other = world();
      other.send.mockRejectedValueOnce(error);
      await other.run();
      expect(other.sends()[0].outcome).toBe(outcome);
      expect((await other.run()).sent).toBe(0);
    }
  });

  it('a read that fails stops it, before any email', async () => {
    for (const failRpc of ['give_welcome_spots', 'studio_email_facts']) {
      const w = world({ failRpc });
      await expect(w.run()).rejects.toThrow('down');
      expect(w.send).not.toHaveBeenCalled();
    }
  });

  it('an email in one language only goes in that one', () => {
    expect(savedEmailIn({ en: WORDS.en }, 'he')).toMatchObject({ lang: 'en', subject: 'Hello' });
    expect(savedEmailIn({}, 'he')).toBeNull();
  });
});
