/**
 * An email meant to go once claims its key before it is sent (1 Jan 2027, prevention after the
 * refund fixes). "Look whether it was sent, then send" lets two calls at the same moment both
 * look, both find nothing and both send: the photo shop, studio shop, pay-direct and thank-you
 * emails did that. sendLoggedAnnouncementOnce claims the key first (notification_log's unique
 * dunning_key index), so only one goes.
 *
 * The rule: a file that asks announcementAlreadySent (it wants the email once) sends with
 * sendLoggedAnnouncementOnce, never the plain sendLoggedAnnouncement.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

const ROOT = resolve(__dirname, '../../../..');
const FUNCTIONS = join(ROOT, 'supabase/functions');

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === 'email-dist' || name === '__tests__' ? [] : files(path);
    return /\.ts$/.test(name) && !/\.test\.ts$/.test(name) ? [path] : [];
  });
}

describe('an email meant to go once', () => {
  const all = files(FUNCTIONS).map((path) => ({ file: relative(ROOT, path), src: readFileSync(path, 'utf8') }));

  it('claims its key before it is sent, in every file that wants it once', () => {
    const lookThenSend = all
      .filter((f) => !f.file.endsWith('_shared/logged-announcement.ts'))
      .filter((f) => /announcementAlreadySent\(/.test(f.src) && /\bsendLoggedAnnouncement\(/.test(f.src))
      .map((f) => f.file);
    expect(lookThenSend).toEqual([]);
  });

  it('sees the files it must (the check is not blind)', () => {
    const once = all.filter((f) => /sendLoggedAnnouncementOnce\(/.test(f.src)).map((f) => f.file);
    for (const f of [
      'supabase/functions/_shared/photo-shop/emails.ts',
      'supabase/functions/_shared/studio-shop/emails.ts',
      'supabase/functions/_shared/client-thanks/send.ts',
      'supabase/functions/_shared/pay-direct/reminders.ts',
      'supabase/functions/client-pay-direct/index.ts',
    ]) expect(once).toContain(f);
  });
});
