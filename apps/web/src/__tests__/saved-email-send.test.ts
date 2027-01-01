/**
 * Sending the saved emails the owner pressed Send on (owner, 1 Jan 2027): as an advertisement, once
 * each, and never again when it may have gone. Who is next is the database's
 * (supabase/tests/saved-email-sends). All names and addresses are made up.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { makeFakeSupabase } from '../test/fakeSupabase';
import { EmailBouncedError, EmailResultUnknownError } from '../../../../supabase/functions/_shared/email-client';
import { runSavedEmailSends, sendSavedEmailTest } from '../../../../supabase/functions/_shared/saved-email-send';
import { parsePastedPeople, savedEmailAd } from '@shared/savedEmails';

const WORDS = { en: { subject: 'Hello', html: '<p>Hi <a href="https://x.test">go</a></p>' } };
/** Sunday 3 January 2027, noon in Israel. */
const NOON = new Date('2027-01-03T10:00:00Z');
const HQ = { id: 'hq', subdomain: 'hq', custom_domain: null, legal_profile: { address: '1 Test Street' } };

beforeEach(() => void vi.stubEnv('APP_ROOT_DOMAIN', 'opalswift.com'));
afterEach(() => void vi.unstubAllEnvs());

function world(people: string[], hq: Record<string, unknown> = HQ) {
  const fake = makeFakeSupabase({
    tenants: [hq],
    platform_saved_emails: [{ id: 'e1', words: WORDS }],
    platform_saved_email_sends: people.map((address) => ({ id: address, address, status: 'waiting', attempts: 0 })),
  } as never);
  const rows = () => fake.db.tables.platform_saved_email_sends as Array<{ id: string; address: string; status: string; attempts: number }>;
  const tried = new Set<string>();
  const rpc = vi.fn(async (): Promise<{ data: unknown; error: { message: string } | null }> => {
    const next = rows().find((r) => r.status === 'waiting' && !tried.has(r.id));
    if (!next) return { data: null, error: null };
    tried.add(next.id);
    Object.assign(next, { status: 'sending', attempts: next.attempts + 1 });
    return { data: { ...next, email_id: 'e1', lang: 'en', tenant_id: 'hq', person_id: null, lead_id: `lead-${next.id}`, words: WORDS }, error: null };
  });
  (fake.client as { rpc: unknown }).rpc = rpc;
  const send = vi.fn(async (_m: { to: string; subject: string; html: string }) => ({ id: 'm' }));
  const signToken = vi.fn(async (_s: unknown, p: { lid?: string }) => `stop-${p.lid}`);
  const run = (now = NOON) => {
    tried.clear();
    return runSavedEmailSends(fake.client as never, { now: () => now, send: send as never, signToken: signToken as never });
  };
  return { run, send, rpc, rows, client: fake.client };
}

describe('sending saved emails', () => {
  it('goes once to each, as an advertisement with its own stop link', async () => {
    const w = world(['a@x.test', 'b@x.test']);
    expect(await w.run()).toEqual({ sent: 2, failed: 0 });
    const [first] = w.send.mock.calls[0];
    expect(first.subject).toBe('פרסומת: Hello');
    expect(first.html).toContain('/unsubscribe/stop-lead-a@x.test"');
    expect(first.html).toContain('OpalSwift, 1 Test Street');
    expect(w.send.mock.calls[1][0].html).toContain('/unsubscribe/stop-lead-b@x.test"');
    expect(await w.run()).toEqual({ sent: 0, failed: 0 });
    expect(w.send).toHaveBeenCalledTimes(2);
  });

  it('waits on Shabbat and at night', async () => {
    const w = world(['a@x.test']);
    for (const now of ['2027-01-02T10:00:00Z', '2027-01-03T01:00:00Z', '2027-01-03T20:00:00Z']) {
      expect(await w.run(new Date(now))).toEqual({ sent: 0, failed: 0 });
    }
    expect(w.rpc).not.toHaveBeenCalled();
  });

  it('bounced, or no answer: never again', async () => {
    for (const [error, status] of [[new EmailBouncedError('x'), 'bounced'], [new EmailResultUnknownError('x'), 'unknown']] as const) {
      const w = world(['a@x.test']);
      w.send.mockRejectedValueOnce(error);
      await w.run();
      expect(w.rows()[0].status).toBe(status);
      expect((await w.run()).sent).toBe(0);
    }
  });

  it('refused: tried again, and given up after three times', async () => {
    const w = world(['a@x.test']);
    w.send.mockRejectedValue(new Error('refused'));
    await w.run();
    expect(w.rows()[0].status).toBe('waiting');
    await w.run();
    await w.run();
    expect(w.rows()[0].status).toBe('failed');
    expect(w.send).toHaveBeenCalledTimes(3);
  });

  it('when the service is full for today, everyone keeps their place', async () => {
    const w = world(['a@x.test', 'b@x.test']);
    w.send.mockRejectedValue(new Error('Resend send failed — HTTP 429: daily quota'));
    await w.run();
    expect(w.send).toHaveBeenCalledTimes(1);
    expect(w.rows().map((r) => [r.status, r.attempts])).toEqual([['waiting', 0], ['waiting', 0]]);
  });

  it('nothing goes without who it is from and a working stop link', async () => {
    const w = world(['a@x.test'], { ...HQ, subdomain: null });
    expect(await w.run()).toEqual({ sent: 0, failed: 1 });
    expect(w.send).not.toHaveBeenCalled();
    expect(w.rows()[0].status).toBe('waiting');
  });

  it('a read that fails stops it', async () => {
    const w = world(['a@x.test']);
    w.rpc.mockResolvedValueOnce({ data: null, error: { message: 'down' } });
    await expect(w.run()).rejects.toThrow('down');
  });

  it('a test goes to the owner only, and changes nothing', async () => {
    const w = world(['a@x.test']);
    expect(await sendSavedEmailTest(w.client as never, { emailId: 'e1', lang: 'he', to: 'owner@x.test' }, w.send as never)).toBe(true);
    expect(w.send.mock.calls.map(([m]) => m.to)).toEqual(['owner@x.test']);
    expect(w.rows()[0].status).toBe('waiting');
    expect(await sendSavedEmailTest(w.client as never, { emailId: 'none', lang: 'en', to: 'owner@x.test' }, w.send as never)).toBe(false);
  });
});

describe('a pasted list', () => {
  it('takes addresses with or without names, each once', () => {
    expect(parsePastedPeople('One <One@x.test>, two@x.test\n"Last, First" <three@x.test>; one@x.test\nfour@x.test five@x.test')).toEqual({
      people: [
        { email: 'one@x.test', name: 'One' },
        { email: 'two@x.test', name: null },
        { email: 'three@x.test', name: 'Last  First' },
        { email: 'four@x.test', name: null },
        { email: 'five@x.test', name: null },
      ],
      wrong: [],
    });
  });
  it('says what is not an address', () => {
    expect(parsePastedPeople('hello\nno@where\nok@x.test')).toEqual({ people: [{ email: 'ok@x.test', name: null }], wrong: ['hello', 'no@where'] });
  });
  it('an email in Hebrew has its footer in Hebrew', () => {
    const ad = savedEmailAd({ lang: 'he', subject: 'שלום', html: '<p>היי</p>' }, { address: null }, 'https://x.test/unsubscribe/t?a=1&b=2');
    expect(ad.html).toContain('dir="rtl"');
    expect(ad.html).toContain('<a href="https://x.test/unsubscribe/t?a=1&amp;b=2"');
    expect(ad.html).toContain('להסרה');
  });
});
