/**
 * The © year in email footers (1 Jan 2027). The shells were built with the year of the day they
 * were built, so a rebuild in January changed every shell, and emails kept last year's year until
 * someone rebuilt them. Now a shell holds {{YEAR}}, filled in with the studio's year as each email
 * is sent: the same source builds the same files whatever the date.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EMAIL_YEAR_PLACEHOLDER, fillEmailYear } from '@shared/email/emailYear';
import { applyEmailBrand } from '../../../../supabase/functions/_shared/email-brand.ts';
import { renderAuthMagicLinkHtml } from '../../../../supabase/functions/_shared/render-auth-email.ts';

const FUNCTIONS = join(__dirname, '../../../../supabase/functions');

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return name === 'email-dist' ? [] : files(p);
    return p.endsWith('.ts') ? [p] : [];
  });
}
const shellFiles = readdirSync(join(FUNCTIONS, '_shared'))
  .filter((d) => d.endsWith('-email-shells'))
  .map((d) => join(FUNCTIONS, '_shared', d, 'generated.ts'));

afterEach(() => vi.useRealTimers());

describe('the footer year is filled in when an email is sent, not when it is built', () => {
  it('no built shell holds a year; each holds the placeholder', () => {
    expect(shellFiles.length).toBeGreaterThan(5);
    for (const file of shellFiles) {
      const src = readFileSync(file, 'utf8');
      expect(src, relative(FUNCTIONS, file)).not.toMatch(/© 20\d\d/);
      expect(src, relative(FUNCTIONS, file)).toContain(EMAIL_YEAR_PLACEHOLDER);
    }
  });

  it('every file that sends a built shell fills the year', () => {
    const users = files(FUNCTIONS).filter((f) => !f.endsWith('generated.ts') && /-email-shells\/generated\.ts"/.test(readFileSync(f, 'utf8')));
    expect(users.length).toBeGreaterThan(5);
    const missing = users.filter((f) => {
      const src = readFileSync(f, 'utf8');
      // A type-only import sends nothing.
      if (!/import \{[^}]*\}\s+from "[^"]*-email-shells\/generated\.ts"/.test(src)) return false;
      return !/applyEmailBrand\(|fillEmailYear\(/.test(src);
    });
    expect(missing.map((f) => relative(FUNCTIONS, f))).toEqual([]);
  });

  it('every shell builder leaves the year to be filled in, so a rebuild never depends on the date', () => {
    const scripts = join(__dirname, '../../../../scripts');
    const builders = readdirSync(scripts).filter((f) => /^build-.*-email-shells\.mjs$/.test(f));
    expect(builders.length).toBeGreaterThan(5);
    for (const name of builders) {
      const src = readFileSync(join(scripts, name), 'utf8');
      const calls = src.split('await renderEmailTemplate({').slice(1);
      expect(calls.length, name).toBeGreaterThan(0);
      for (const call of calls) expect(call.slice(0, 200), name).toMatch(/year: EMAIL_YEAR_PLACEHOLDER/);
    }
    // The footer takes the year it is given, else today's studio year (the app's own previews).
    const base = readFileSync(join(__dirname, '../../../../packages/shared/src/email-templates/BaseEmailTemplate.tsx'), 'utf8');
    expect(base).toMatch(/const year = footer\.year \?\? emailYear\(\);/);
    expect(base).not.toMatch(/getFullYear\(\)/);
  });

  it('an email sent just after midnight on 1 January in Israel says the new year', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2031-12-31T22:30:00Z')); // 00:30 on 1 Jan 2032 in Israel
    const shell = `<p>© ${EMAIL_YEAR_PLACEHOLDER} Studio. All rights reserved.</p>`;
    expect(applyEmailBrand(shell, '#7c3aed', '#ec4899')).toBe('<p>© 2032 Studio. All rights reserved.</p>');
    expect(fillEmailYear(shell, new Date('2031-06-01T10:00:00Z'))).toContain('© 2031 Studio');
    const magic = renderAuthMagicLinkHtml({
      language: 'he', schoolName: 'Studio', magicLinkUrl: 'https://x.test', primaryColor: '#7c3aed', accentColor: '#ec4899',
    } as never);
    expect(magic).toContain('2032');
    expect(magic).not.toContain(EMAIL_YEAR_PLACEHOLDER);
  });
});
