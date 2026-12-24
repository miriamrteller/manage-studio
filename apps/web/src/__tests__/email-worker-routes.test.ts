/**
 * The email worker (workers/lead-email-ingest) after payment screenshots by email (24 Dec 2026):
 * lead mail and every other opalswift.com address work exactly as before, and a payment email
 * it can't hand over is forwarded like any unrouted address, so no mail is ever lost.
 * Emails that don't ask for money keep the studio's own Reply-To.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import worker from '../../../../workers/lead-email-ingest/src/index.ts';
import { paymentReplyTo } from '../../../../supabase/functions/_shared/email-reply/reply-address.ts';

const INGEST = 'https://project.example.test/functions/v1/crm-lead-ingest';
const PAY_DIRECT = 'https://project.example.test/functions/v1/client-pay-direct';
const env = { CRM_INGEST_URL: INGEST, CRM_INGEST_SECRET: 'test-key', FORWARD_UNROUTED_TO: 'owner@example.test' };
const TOKEN = 'abcdefghijklmnopqrstuvwx';

function mail(to: string, body = 'Hello, I would like to book a class.') {
  const raw = [
    'From: Example Parent <parent@example.test>',
    `To: ${to}`,
    'Subject: Test',
    'Message-ID: <m1@example.test>',
    'Content-Type: text/plain; charset=utf-8',
    '',
    body,
    '',
  ].join('\r\n');
  const forward = vi.fn(async () => undefined);
  const setReject = vi.fn();
  return {
    message: {
      from: 'parent@example.test',
      to,
      raw: new Response(raw).body as ReadableStream,
      headers: new Headers({ 'Message-ID': '<m1@example.test>' }),
      forward,
      setReject,
    },
    forward,
    setReject,
  };
}

let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => {
  fetchMock = vi.fn(async () => new Response(JSON.stringify({ ok: true }), { status: 200 }));
  vi.stubGlobal('fetch', fetchMock);
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('mail that worked before still works the same', () => {
  it('leads-<studio>@ still becomes a lead through crm-lead-ingest, and nothing else is called', async () => {
    const { message, forward } = mail('leads-studio-one@opalswift.com');
    await worker.email(message, env);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(INGEST);
    const body = JSON.parse(String(init.body));
    expect(body.tenantSubdomain).toBe('studio-one');
    expect(body.message.fromEmail).toBe('parent@example.test');
    expect(body.action).toBeUndefined();
    expect(forward).not.toHaveBeenCalled();
  });

  it('any other address is still forwarded to the owner, untouched', async () => {
    for (const to of ['support@opalswift.com', 'reply-tooshort@opalswift.com', 'payments@opalswift.com']) {
      const { message, forward } = mail(to);
      await worker.email(message, env);
      expect(forward, to).toHaveBeenCalledWith('owner@example.test');
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('payment emails', () => {
  it('a reply to a payment email goes to client-pay-direct with the key', async () => {
    const { message, forward } = mail(`reply-${TOKEN}@opalswift.com`, 'Paid, thanks');
    await worker.email(message, env);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(PAY_DIRECT);
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer test-key');
    const body = JSON.parse(String(init.body));
    expect(body).toMatchObject({ action: 'email_in', to: `reply-${TOKEN}@opalswift.com`, files: [], dropped: [] });
    expect(body.message.text).toContain('Paid, thanks');
    expect(forward).not.toHaveBeenCalled();
  });

  it('is never lost: a failure makes the sender try again, an unknown address is forwarded or refused', async () => {
    // The function failed or is unreachable: throw, so Cloudflare answers 4xx and the sender retries.
    fetchMock.mockResolvedValueOnce(new Response('boom', { status: 500 }));
    const failed = mail('payments-studio-one@opalswift.com');
    await expect(worker.email(failed.message, env)).rejects.toThrow();
    expect(failed.forward).not.toHaveBeenCalled();
    fetchMock.mockRejectedValueOnce(new Error('network'));
    const unreachable = mail(`reply-${TOKEN}@opalswift.com`);
    await expect(worker.email(unreachable.message, env)).rejects.toThrow();

    // Unknown address: forwarded when a forwarding address is set ...
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ unknown: true }), { status: 200 }));
    const unknown = mail(`reply-${TOKEN}@opalswift.com`);
    await worker.email(unknown.message, env);
    expect(unknown.forward).toHaveBeenCalledWith('owner@example.test');

    // ... and refused (the sender is told) when none is.
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ unknown: true }), { status: 200 }));
    const nowhere = mail(`reply-${TOKEN}@opalswift.com`);
    await worker.email(nowhere.message, { ...env, FORWARD_UNROUTED_TO: '' });
    expect(nowhere.forward).not.toHaveBeenCalled();
    expect(nowhere.setReject).toHaveBeenCalled();
  });
});

describe("the studio's own Reply-To stays wherever an email doesn't ask for money", () => {
  it('no payment, or the feature not reached yet: the studio inbox', async () => {
    const service = {
      from: () => ({
        select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { subdomain: 'studio', early_features: false } }) }) }),
      }),
    };
    const s = service as unknown as Parameters<typeof paymentReplyTo>[0];
    expect(await paymentReplyTo(s, 't1', null, 'studio@example.test')).toBe('studio@example.test');
    vi.stubEnv('PLATFORM_EMAIL_DOMAIN', 'opalswift.test');
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-20T12:00:00Z'));
    expect(await paymentReplyTo(s, 't1', { engagement_id: 'e1' }, 'studio@example.test')).toBe('studio@example.test');
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });
});
