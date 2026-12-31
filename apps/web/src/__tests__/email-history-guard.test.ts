/**
 * Prevention for #1318 (and #1300 before it): emails reached clients but never showed in the
 * studio's Notifications › History, because each sender had to remember to write its own
 * notification_log row and several did not. Nothing checked it.
 *
 * The rule, for every Edge Function: each sendHtmlEmail / sendRenderedEmail call passes
 * `history:` (written once by the email client, sent or failed), or its file writes the row
 * itself, or the email goes to the studio or OpalSwift rather than a client (listed with why).
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { loggedEmailNameKey } from '@shared/notifications';

const root = resolve(__dirname, '../../../..');
const functionsDir = join(root, 'supabase/functions');

/** Files whose emails never go to a studio's client, so they are not the studio's History. */
const NOT_TO_CLIENTS: Record<string, string> = {
  'supabase/functions/_shared/email-client.ts': 'the email client itself',
  'supabase/functions/_shared/email-send.ts': 'passes history on to the email client',
  'supabase/functions/send-auth-email/index.ts': 'sign-in and password emails from the sign-in service',
  'supabase/functions/send-otp-email/index.ts': 'one-time sign-in codes',
  'supabase/functions/run-platform-billing/index.ts': "OpalSwift's own billing emails to studios",
  'supabase/functions/_shared/payments/takbull/platform-decline-send.ts': "OpalSwift's own declined-card email to the studio's admins",
  'supabase/functions/send-auto-email-test/index.ts': 'a test email to the studio itself',
  'supabase/functions/notify-problem-report/index.ts': 'problem reports to OpalSwift',
  'supabase/functions/_shared/bugs/notices.ts': 'bug notices from OpalSwift to studios',
  'supabase/functions/_shared/email-reply/relay.ts': "a client's reply passed on to the studio",
  'supabase/functions/_shared/help-answers/answers.ts': 'answers from OpalSwift to studios',
  'supabase/functions/_shared/ideas/flow.ts': 'idea updates between OpalSwift and studios',
  'supabase/functions/_shared/payments/receipt-test-email.ts': 'a test receipt to the studio itself',
  'supabase/functions/_shared/payments/send-payment-document-admin-email.ts': 'a copy for the studio',
  'supabase/functions/_shared/payments/check-missing-documents.ts': 'a notice to the studio',
  'supabase/functions/_shared/payments/takbull/platform-alerts.ts': 'alerts to OpalSwift',
  'supabase/functions/_shared/payments/takbull/card-account-alerts.ts': 'alerts to OpalSwift about studio card accounts',
  'supabase/functions/_shared/payments/takbull/platform-setup-offer-send.ts': "OpalSwift's own offer to studios",
  'supabase/functions/_shared/studio-tips.ts': 'tips from OpalSwift to studios',
};

/** A file writes its History rows itself. */
const LOGS_ITSELF = /\.from\(["']notification_log["']\)|recordSentEmail\(|sendLoggedAnnouncement\(/;

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (name === 'email-dist' || name === 'node_modules') return [];
    if (statSync(path).isDirectory()) return sources(path);
    return /\.ts$/.test(name) && !/\.test\.ts$/.test(name) ? [path] : [];
  });
}

/** The text of each `sendHtmlEmail({ ... })` / `sendRenderedEmail({ ... })` call. */
function calls(src: string): string[] {
  const out: string[] = [];
  for (const m of src.matchAll(/\b(?:sendHtmlEmail|sendRenderedEmail)\(\{/g)) {
    let depth = 1;
    let i = (m.index ?? 0) + m[0].length;
    for (; i < src.length && depth > 0; i++) {
      if (src[i] === '{') depth++;
      else if (src[i] === '}') depth--;
    }
    out.push(src.slice(m.index ?? 0, i));
  }
  return out;
}

const files = sources(functionsDir).map((path) => ({
  file: relative(root, path).replace(/\\/g, '/'),
  src: readFileSync(path, 'utf8'),
}));

describe('every email to a client shows in Notifications History (prevention for #1318)', () => {
  it('finds the senders', () => {
    expect(files.filter(({ src }) => calls(src).length > 0).length).toBeGreaterThan(15);
  });

  it('each call passes history, or its file logs itself, or it goes to the studio (listed)', () => {
    const missing: string[] = [];
    for (const { file, src } of files) {
      if (file in NOT_TO_CLIENTS || LOGS_ITSELF.test(src)) continue;
      for (const call of calls(src)) {
        // An email to the studio's own admins is not a client email.
        if (/\bto:\s*adminEmail\b/.test(call)) continue;
        if (!/\bhistory:/.test(call)) missing.push(`${file}: ${call.split('\n')[0].trim()}`);
      }
    }
    expect(missing).toEqual([]);
  });

  it('every listed file still sends email (the list stays true)', () => {
    for (const file of Object.keys(NOT_TO_CLIENTS)) {
      const found = files.find((f) => f.file === file);
      expect(found, file).toBeTruthy();
    }
  });

  it('every History key that is written has a plain name', () => {
    const keys = new Set<string>();
    for (const { src } of files) {
      for (const m of src.matchAll(/history:\s*\{[^}]*loggedAs:\s*"([a-z_]+)"/g)) keys.add(m[1]);
      for (const m of src.matchAll(/recordSentEmail\([^)]*?templateName:\s*"([a-z_]+)"/g)) keys.add(m[1]);
    }
    expect(keys.size).toBeGreaterThan(5);
    expect([...keys].filter((k) => loggedEmailNameKey(k) === 'other')).toEqual([]);
  });
});

describe('the email client writes the History row (prevention for #1318)', () => {
  it('a failed send writes one failed row and still fails', async () => {
    const { sendHtmlEmail } = await import('../../../../supabase/functions/_shared/email-client.ts');
    const rows: Record<string, unknown>[] = [];
    const client = { from: () => ({ insert: (row: Record<string, unknown>) => { rows.push(row); return Promise.resolve({ error: null }); } }) };
    const env = { ...process.env };
    for (const k of ['EMAIL_TRANSPORT', 'CLOUDFLARE_ACCOUNT_ID', 'CLOUDFLARE_EMAIL_API_TOKEN', 'RESEND_API_KEY']) delete process.env[k];
    try {
      await expect(sendHtmlEmail({
        to: 'client@example.test', from: 'Studio <studio@example.test>', subject: 'Hello', html: '<p>Hi</p>',
        history: { client, tenantId: 't1', loggedAs: 'card_link', personId: 'p1' },
      })).rejects.toThrow();
    } finally {
      process.env = env;
    }
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ tenant_id: 't1', recipient_email: 'client@example.test', template_name: 'card_link', status: 'failed', subject: 'Hello' });
  });
});
