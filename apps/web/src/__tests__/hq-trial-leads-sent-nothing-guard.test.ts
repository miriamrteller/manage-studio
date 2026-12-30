/**
 * Trial studios show as leads in HQ (25 Dec 2026) and are sent nothing automatically.
 * Every Edge Function file that reads the leads table is listed here with how it treats those
 * leads. An automatic sender must leave them out with trialLeadIds (platform-hq-leads.ts).
 * A new file that reads leads fails this test until it is added with its reason.
 */
import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const FUNCTIONS = join(__dirname, '../../../../supabase/functions');

/** Automatic senders: each must call trialLeadIds. */
const AUTOMATIC_SENDERS = new Set([
  '_shared/enrol-reminder-send.ts',
  '_shared/trial-send.ts',
  '_shared/signup-reminder.ts',
]);

/** Files that read leads but never send to one on their own, with why. */
const NOT_AUTOMATIC: Record<string, string> = {
  '_shared/platform-hq-leads.ts': 'writes the trial-studio leads; the new-lead alert goes to HQ, never the studio',
  '_shared/auto-email-send.ts': 'reads leads of booked lead_trials only; trial studios have none',
  '_shared/trial-booking.ts': 'a trial the person booked themselves',
  '_shared/lead-trial.ts': 'updates a lead after its own trial form',
  '_shared/resolve-email-language.ts': 'language lookup only',
  '_shared/crm-contract/lead-ingest-core.ts': 'stores a lead that came in',
  '_shared/crm-contract/lead-marketing-consent.ts': 'records and reads who agreed to news; sends nothing',
  'lead-trial-offer/index.ts': 'the studio picks the leads by hand and presses send',
  'crm-lead-capture/index.ts': 'records consent from the lead form',
  'accept-waiver/index.ts': 'the lead signs their own trial form',
  'lead-trial-waiver/index.ts': 'the lead opens their own trial form link',
  'twilio-inbound/index.ts': 'STOP reply: marketing consent off',
  'crm-contacts/index.ts': 'the studio\'s own list in the app',
  'marketing-unsubscribe/index.ts': 'unsubscribe link',
  'run-lead-followup-digest/index.ts': 'emails the studio about leads with a follow-up date; trial studios have none',
};

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return files(p);
    return p.endsWith('.ts') && !p.endsWith('.test.ts') ? [p] : [];
  });
}

const readers = files(FUNCTIONS)
  .filter((p) => /from\(\s*["']leads["']\s*\)/.test(readFileSync(p, 'utf8')))
  .map((p) => relative(FUNCTIONS, p).split('\\').join('/'));

describe('HQ trial-studio leads are sent nothing', () => {
  it('every file that reads leads is listed with how it treats trial studios', () => {
    const unlisted = readers.filter((f) => !AUTOMATIC_SENDERS.has(f) && !(f in NOT_AUTOMATIC));
    expect(unlisted).toEqual([]);
  });

  it('every automatic sender leaves trial studios out', () => {
    for (const f of AUTOMATIC_SENDERS) {
      expect(readFileSync(join(FUNCTIONS, f), 'utf8'), f).toMatch(/trialLeadIds\(/);
    }
  });
});
