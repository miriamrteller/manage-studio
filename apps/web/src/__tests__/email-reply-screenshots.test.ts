/**
 * Payment screenshots sent by email (owner, 24 Dec 2026): a reply to a payment email is saved on
 * that payment and passed on to the studio; a screenshot the studio forwards to its payments
 * address waits for the studio to pick whose payment it is. Nothing is marked paid by email.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  guessClientFromText,
  isKnownSender,
  parseInboundAddress,
  paymentsAddress,
  pickScreenshot,
  replyAddress,
  replyTokenFromBytes,
  REPLY_TOKEN_PATTERN,
  SCREENSHOT_MIN_BYTES,
  EMAIL_REPLY_RELEASE_ID,
} from '@shared/emailReplies';
import { PROOF_MAX_BYTES } from '@shared/paymentMethods';
import { isReleaseIdFor, RELEASES } from '@shared/releases';
import { buildRelayEmail, relayRetryDue } from '../../../../supabase/functions/_shared/email-reply/relay.ts';

const root = join(__dirname, '../../../..');
const read = (path: string) => readFileSync(join(root, path), 'utf8');

describe('inbound addresses', () => {
  const token = replyTokenFromBytes(new Uint8Array(24).map((_, i) => i * 7));

  it('makes reply tokens that cannot be mistaken for anything else', () => {
    expect(token).toMatch(REPLY_TOKEN_PATTERN);
    expect(replyAddress(token, 'opalswift.com')).toBe(`reply-${token}@opalswift.com`);
  });

  it('tells reply and payments addresses apart, and ignores everything else', () => {
    expect(parseInboundAddress(`Reply-${token.toUpperCase()}@opalswift.com`)).toEqual({ kind: 'reply', token });
    expect(parseInboundAddress(paymentsAddress('studio-one', 'opalswift.com'))).toEqual({ kind: 'payments', subdomain: 'studio-one' });
    expect(parseInboundAddress('reply-short@opalswift.com')).toBeNull();
    expect(parseInboundAddress('leads-studio@opalswift.com')).toBeNull();
    expect(parseInboundAddress('support@opalswift.com')).toBeNull();
    expect(parseInboundAddress('')).toBeNull();
  });
});

describe('which attachment is the screenshot', () => {
  const file = (contentType: string, size: number) => ({ filename: 'f', contentType, size });

  it('skips logos, other files and pictures too big to keep, and picks the biggest picture', () => {
    expect(pickScreenshot([file('image/png', SCREENSHOT_MIN_BYTES - 1)])).toBe(-1);
    expect(pickScreenshot([file('application/pdf', 200_000)])).toBe(-1);
    expect(pickScreenshot([file('image/jpeg', PROOF_MAX_BYTES + 1)])).toBe(-1);
    expect(pickScreenshot([file('image/gif', 200_000)])).toBe(-1);
    expect(
      pickScreenshot([file('image/png', 5_000), file('image/jpeg', 90_000), file('image/webp; name=x', 300_000)]),
    ).toBe(2);
  });
});

describe('who sent it', () => {
  it('matches the client or parent address whatever the case or display name', () => {
    expect(isKnownSender('Parent <Parent@Example.test>', ['parent@example.test'])).toBe(true);
    expect(isKnownSender('other@example.test', ['parent@example.test', null])).toBe(false);
    expect(isKnownSender('', ['parent@example.test'])).toBe(false);
  });

  it('guesses the client of a forwarded screenshot only when exactly one owing client is named', () => {
    const clients = [
      { personId: 'a', personName: 'Dana Example' },
      { personId: 'b', personName: 'Noa Sample' },
      { personId: 'c', personName: 'Al' },
    ];
    expect(guessClientFromText('Fwd: transfer from Dana Example', clients)).toBe('a');
    expect(guessClientFromText('Dana Example and Noa Sample', clients)).toBeNull();
    expect(guessClientFromText('Al paid', clients)).toBeNull();
    expect(guessClientFromText(null, clients)).toBeNull();
  });
});

describe('the email the studio gets', () => {
  const payload = {
    fromEmail: 'parent@example.test',
    fromName: 'Example Parent',
    subject: 'Re: Payment for March classes',
    text: 'Paid, screenshot attached <b>thanks</b>',
    note: {
      kind: 'saved' as const,
      clientName: 'Example Client',
      what: 'March classes',
      amount: '₪350',
      otherAddress: true,
      confirmUrl: 'https://studio.example.test/admin/finance/payments',
    },
    dropped: ['video.mov'],
  };

  it('says what was saved, links to confirm, and passes the client text on safely', () => {
    for (const language of ['en', 'he'] as const) {
      const email = buildRelayEmail(payload, language);
      expect(email.subject).toBe(payload.subject);
      expect(email.html).toContain(payload.note.confirmUrl);
      expect(email.html).toContain('&lt;b&gt;thanks&lt;/b&gt;');
      expect(email.html).not.toContain('<b>thanks</b>');
      expect(email.text).toContain('video.mov');
      expect(email.html).toContain(language === 'he' ? 'dir="rtl"' : 'dir="ltr"');
    }
    expect(buildRelayEmail(payload, 'en').text).toContain('different email address');
  });

  it('passes a reply on whole when nothing was saved', () => {
    const email = buildRelayEmail({ ...payload, note: null, dropped: [] }, 'en');
    expect(email.html).not.toContain('Confirm payment');
    expect(email.text).toContain('Paid, screenshot attached');
  });

  it('tries a kept reply again, waiting longer each time, and stops in the end', () => {
    const came = '2026-12-24T10:00:00Z';
    expect(relayRetryDue(came, 0, new Date('2026-12-24T10:00:00Z'))).toBe(true);
    expect(relayRetryDue(came, 3, new Date('2026-12-24T10:08:00Z'))).toBe(false);
    expect(relayRetryDue(came, 3, new Date('2026-12-24T10:09:00Z'))).toBe(true);
    expect(relayRetryDue(came, 48, new Date('2027-01-24T10:00:00Z'))).toBe(false);
  });
});

describe('payment emails carry the private reply address, and nothing is marked paid by email', () => {
  it('every email that asks for money uses it', () => {
    for (const path of [
      'supabase/functions/_shared/jobs/send-request-link-email.ts',
      'supabase/functions/_shared/collections/send-payment-dunning-reminder.ts',
      'supabase/functions/send-admin-enrolment-link/index.ts',
    ]) {
      expect(read(path), path).toContain('paymentReplyTo(');
    }
    for (const path of [
      'supabase/functions/_shared/pay-direct/reminders.ts',
      'supabase/functions/_shared/client-thanks/send.ts',
    ]) {
      expect(read(path), path).toContain('replyFor:');
    }
  });

  it('the email handling never records a payment', () => {
    const handler = read('supabase/functions/client-pay-direct/index.ts');
    const start = handler.indexOf('// Screenshots that arrive by email');
    const end = handler.indexOf('Deno.serve(');
    const part = handler.slice(start, end);
    expect(start).toBeGreaterThan(0);
    expect(part).not.toMatch(/record[-_]payment|record_job_request|mark_paid|status:\s*["']paid/);
    const sql = read('supabase/migrations/20261224093944_email_reply_screenshots.sql');
    expect(sql).not.toMatch(/status\s*=\s*'paid'|record_job_request/);
  });

  it('is on for every studio once the email worker is live, and tells studios what changes', () => {
    // Step 2 of the deploy order: the worker and backend went live first, then this entry.
    const entry = RELEASES.find((r) => r.id === EMAIL_REPLY_RELEASE_ID);
    expect(entry).toBeDefined();
    expect(entry?.needsAction).toBe(true);
    expect(entry?.gated).toBe(false);
    expect(isReleaseIdFor(EMAIL_REPLY_RELEASE_ID, entry!.liveOn, false)).toBe(true);
  });
});
