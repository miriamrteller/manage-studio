/**
 * Trial-end emails: 3 days before, and on the day; each once; none for studios with a plan or
 * without a trial end date. The pause steps' own emails are platform-pause-emails.test.ts.
 */
import { describe, it, expect, vi } from 'vitest';
import { makeFakeSupabase } from '../test/fakeSupabase';
import { runTrialEmails, trialEmail, trialEmailStage } from '../../../../supabase/functions/_shared/platform-trial-emails';

const END = '2027-01-06T08:00:00.000Z';
const at = (iso: string) => new Date(iso);

describe('which email is due', () => {
  it('before, on the day, then nothing (the pause emails take over)', () => {
    expect(trialEmailStage(END, at('2027-01-02T08:00:00Z'), [])).toBeNull();
    expect(trialEmailStage(END, at('2027-01-03T08:00:00Z'), [])).toBe('before');
    expect(trialEmailStage(END, at('2027-01-06T09:00:00Z'), ['before'])).toBe('ended');
    expect(trialEmailStage(END, at('2027-01-08T09:00:00Z'), ['before', 'ended'])).toBeNull();
    // 10 Jan is the first step's reminder (13 Jan less 3 days): too late for "ended".
    expect(trialEmailStage(END, at('2027-01-09T09:00:00Z'), ['before'])).toBe('ended');
    expect(trialEmailStage(END, at('2027-01-10T09:00:00Z'), ['before'])).toBeNull();
  });
  it('never twice, and never an earlier one after a later one', () => {
    expect(trialEmailStage(END, at('2027-01-04T08:00:00Z'), ['before'])).toBeNull();
    expect(trialEmailStage(END, at('2027-01-04T08:00:00Z'), ['ended'])).toBeNull();
  });
  it('a missed day sends only the latest one due', () => {
    expect(trialEmailStage(END, at('2027-01-08T08:00:00Z'), [])).toBe('ended');
  });
});

describe('the emails say what happens next', () => {
  it('before: the end date, both prices, and what happens without a plan', () => {
    const m = trialEmail({ stage: 'before', language: 'en', studioName: 'Harbour Yoga', trialEndsAt: END, planUrl: 'https://x/admin/settings/payments' });
    expect(m.subject).toBe('Your OpalSwift free trial ends on 6 January 2027');
    expect(m.html).toContain('a month billed yearly');
    expect(m.html).toContain('2,388');
    expect(m.html).toContain('229');
    expect(m.html).toContain('After 90 days without a plan, we email you a full copy of your data and then delete your studio.');
    expect(m.html).not.toContain('nothing is deleted');
    expect(m.html).toContain("from 13 January 2027 you can't add new clients");
    expect(m.html).toContain('from 20 January 2027 the admin pages');
    expect(m.html).toContain('from 3 February 2027 online bookings pause');
    expect(m.html).toContain('Clients can always pay what they owe.');
  });
  it('trial-email-old-price: names the price this studio pays, in both languages (28 Dec 2026)', () => {
    // It said only ₪199 / ₪229 to studios promised the joining price.
    const base = { stage: 'before' as const, studioName: 'Harbour', trialEndsAt: END, planUrl: 'https://x' };
    for (const language of ['en', 'he'] as const) {
      const joining = trialEmail({ ...base, language, price: { ownOverride: null, joining: { lastDay: '2027-01-31', monthlyAgorot: 14_900, yearAgorot: 178_800 } } }).html;
      expect(joining).toContain('149');
      expect(joining).toContain('229');
      expect(joining).toContain('1,788');
      expect(joining).not.toMatch(/₪99|99 ₪/);
      const own = trialEmail({ ...base, language, price: { ownOverride: 8_800, joining: null } }).html;
      expect(own).toContain('88');
      expect(own).not.toMatch(/229|199/);
    }
  });
  it('Hebrew, right to left', () => {
    const m = trialEmail({ stage: 'ended', language: 'he', studioName: 'Harbour', trialEndsAt: END, planUrl: 'https://x' });
    expect(m.html).toContain('dir="rtl"');
    expect(m.subject).toContain('הסתיימה');
  });
});

describe('the daily run', () => {
  it('emails a studio once, skips studios with a plan', async () => {
    const { db, client } = makeFakeSupabase({
      tenants: [
        { id: 'a', trial_ends_at: END, trial_emails_sent: [] },
        { id: 'b', trial_ends_at: END, trial_emails_sent: [] },
      ],
      studio_subscriptions: [{ tenant_id: 'b', card_last4: '4242' }],
    } as Record<string, Array<Record<string, unknown>>>);
    const send = vi.fn(async () => undefined);
    const now = () => at('2027-01-03T08:00:00Z');
    expect(await runTrialEmails(client as never, { send, now })).toEqual({ sent: 1 });
    expect(send).toHaveBeenCalledWith('a', 'before', END);
    expect(db.tables.tenants[0].trial_emails_sent).toEqual(['before']);
    expect(await runTrialEmails(client as never, { send, now })).toEqual({ sent: 0 });
  });

  it('trial-email-plan-read-ignored: if the plans can\'t be read, nobody is emailed', async () => {
    const { db, client } = makeFakeSupabase({
      tenants: [{ id: 'b', trial_ends_at: END, trial_emails_sent: [] }],
      studio_subscriptions: [{ tenant_id: 'b', card_last4: '4242' }],
    } as Record<string, Array<Record<string, unknown>>>);
    const failing = {
      ...client,
      from: (table: string) => table === 'studio_subscriptions'
        ? { select: () => ({ in: async () => ({ data: null, error: { message: 'timeout' } }) }) }
        : client.from(table),
    };
    const send = vi.fn(async () => undefined);
    await expect(runTrialEmails(failing as never, { send, now: () => at('2027-01-03T08:00:00Z') })).rejects.toThrow('timeout');
    expect(send).not.toHaveBeenCalled();
    expect(db.tables.tenants[0].trial_emails_sent).toEqual([]);
  });
});
