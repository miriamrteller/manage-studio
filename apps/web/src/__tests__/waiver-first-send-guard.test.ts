/**
 * Prevention for #1319: the first contract email said "A reminder", because the first send was
 * drawn with the reminder template and kept its reminder subject and opening. Nothing checked
 * which senders were reminders. The studio's own "send the form" email had the same mistake.
 *
 * The rule, for every Edge Function: an email drawn with the WAIVER_REMINDER template is either
 * a real reminder (listed below, with why) or a first send that takes firstSendWaiverWords for
 * both its subject and its opening.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { firstSendWaiverWords } from '../../../../supabase/functions/_shared/render-waiver-reminder-email.ts';

const root = resolve(__dirname, '../../../..');
const functionsDir = join(root, 'supabase/functions');

/** Real reminders: sent after a first email went out, so "A reminder" is true. */
const REAL_REMINDERS: Record<string, string> = {
  'supabase/functions/send-waiver-reminder/index.ts': '5 days and 48 hours before the deadline, after the form was first sent',
};

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (name === 'email-dist' || name === 'node_modules') return [];
    if (statSync(path).isDirectory()) return sources(path);
    return /\.ts$/.test(name) && !/\.test\.ts$/.test(name) ? [path] : [];
  });
}

describe('a first email never calls itself a reminder (prevention for #1319)', () => {
  const senders = sources(functionsDir)
    .map((path) => ({ file: relative(root, path).replace(/\\/g, '/'), src: readFileSync(path, 'utf8') }))
    .filter(({ src }) => /templateName:\s*EMAIL_TEMPLATE_NAMES\.WAIVER_REMINDER/.test(src));

  it('finds the senders', () => {
    expect(senders.map((s) => s.file)).toEqual(expect.arrayContaining([
      'supabase/functions/send-job-contract-link/index.ts',
      'supabase/functions/send-admin-waiver-link/index.ts',
      'supabase/functions/send-waiver-reminder/index.ts',
    ]));
  });

  it('every sender is a listed real reminder, or uses the first-send subject and opening', () => {
    const wrong = senders
      .filter(({ file }) => !(file in REAL_REMINDERS))
      .filter(({ src }) => !(/subject:\s*firstWords\.subject/.test(src) && /ownMessage:\s*firstWords\.message/.test(src)))
      .map(({ file }) => file);
    expect(wrong).toEqual([]);
  });

  it('every listed reminder still exists', () => {
    for (const file of Object.keys(REAL_REMINDERS)) expect(senders.map((s) => s.file)).toContain(file);
  });

  it('first-send words never say "reminder", for every document and both languages', () => {
    for (const kind of ['form', 'health_declaration', 'contract'] as const) {
      for (const language of ['en', 'he'] as const) {
        const words = firstSendWaiverWords({ language, kind, studio: 'Studio', item: 'Ballet' });
        expect(words.subject).toContain('Ballet');
        expect(words.subject).not.toMatch(/remind|תזכורת|lead_share/i);
        expect(words.message).not.toMatch(/remind|תזכורת|lead_share/i);
        expect(words.message.trim()).not.toBe('');
      }
    }
  });

  it("the studio's own words win, and the document follows the studio's type", () => {
    expect(firstSendWaiverWords({ language: 'en', kind: 'form', studio: 'S', item: 'x', ownMessage: 'Hi!' }).message).toBe('Hi!');
    expect(firstSendWaiverWords({ language: 'en', vertical: 'photographer', studio: 'S', item: 'x' }).subject).toMatch(/contract/i);
  });
});
