/**
 * Every email and every document OpalSwift makes says "Powered by OpalSwift", with the logo
 * and a link to opalswift.com (owner, 23 Dec 2026). It is added in one place per kind, so a
 * new email or document can't miss it:
 * - emails: sendHtmlEmail (supabase/functions/_shared/email-client.ts), where every email
 *   leaves. Nothing else may talk to the mail services.
 * - PDFs: anything that makes a PDF must draw the line (today: contract-pdf/render.ts).
 * - pages: the studio pages' footer (AppLayout), so quotes, forms, pay and enrol pages carry it.
 * Run: pnpm -C apps/web test powered-by-guard
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  OPALSWIFT_LOGO_URL,
  OPALSWIFT_SITE_URL,
  POWERED_BY_EMAIL_MARK,
  emailLanguageOf,
  poweredByWords,
  withPoweredByHtml,
  withPoweredByText,
} from '@shared/poweredBy';
import { SUPPORTED_LANGUAGES } from '@shared/i18n/languages';

const REPO = resolve(__dirname, '../../../..');
const SKIPPED_DIRS = new Set(['node_modules', 'email-dist', '__tests__', 'dist']);
const read = (path: string) => readFileSync(join(REPO, path), 'utf8');

function sourceFiles(dir: string): string[] {
  let entries: string[];
  try {
    entries = readdirSync(join(REPO, dir));
  } catch {
    return [];
  }
  return entries.flatMap((name) => {
    const path = `${dir}/${name}`;
    if (statSync(join(REPO, path)).isDirectory()) return SKIPPED_DIRS.has(name) ? [] : sourceFiles(path);
    return /\.(ts|tsx|js|mjs)$/.test(name) && !/\.test\.(ts|tsx)$/.test(name) ? [path] : [];
  });
}

const SERVER_FILES = [...sourceFiles('supabase/functions'), ...sourceFiles('workers'), ...sourceFiles('apps/web/src')];

describe('Powered by OpalSwift: emails', () => {
  it('only sendHtmlEmail talks to the mail services, and it adds the line', () => {
    const mailApi = /api\.resend\.com|\/email\/sending\/send|api\.mailchannels|api\.sendgrid|api\.postmarkapp|api\.mailgun/;
    const senders = SERVER_FILES.filter((path) => mailApi.test(read(path)));
    expect(senders, 'Send email only through sendHtmlEmail (_shared/email-client.ts)').toEqual([
      'supabase/functions/_shared/email-client.ts',
    ]);
    const client = read('supabase/functions/_shared/email-client.ts');
    expect(client).toMatch(/Promise<SendEmailResult> \{\n {2}options = notFromItself\(withPoweredBy\(options\)\);/);
  });

  it('adds it once, before </body>, in the email language', () => {
    const en = withPoweredByHtml('<!doctype html><html lang="en" dir="ltr"><body><p>Hi</p></body></html>');
    expect(en).toContain(`<p>Hi</p>${POWERED_BY_EMAIL_MARK}`);
    expect(en).toMatch(/<\/table><\/body><\/html>$/);
    expect(en).toContain('Powered by OpalSwift');
    expect(en).toContain(`href="${OPALSWIFT_SITE_URL}"`);
    expect(en).toContain(`src="${OPALSWIFT_LOGO_URL}"`);
    expect(en).toContain('alt="OpalSwift logo"');
    expect(withPoweredByHtml(en)).toBe(en);

    const he = withPoweredByHtml('<!doctype html><html dir="rtl"><body>שלום</body></html>');
    expect(he).toContain('מופעל על ידי OpalSwift');
    expect(he).toContain('dir="rtl"');

    expect(withPoweredByHtml('<p>no body tag</p>')).toMatch(/<\/table>$/);
  });

  it('reads the language from the email', () => {
    expect(emailLanguageOf('<html lang="he" dir="rtl">')).toBe('he');
    expect(emailLanguageOf('<html dir="rtl"><body>')).toBe('he');
    expect(emailLanguageOf('<html lang="en">')).toBe('en');
    expect(emailLanguageOf('<p>hello</p>')).toBe('en');
  });

  it('adds it to the plain-text part once', () => {
    const text = withPoweredByText('Hello', 'en');
    expect(text).toBe('Hello\n\n--\nPowered by OpalSwift: https://opalswift.com');
    expect(withPoweredByText(text, 'en')).toBe(text);
  });

  it('has its words in every language', () => {
    for (const language of SUPPORTED_LANGUAGES) {
      const words = poweredByWords(language);
      expect(words.text, language).toContain('OpalSwift');
      expect(words.logoAlt, language).toContain('OpalSwift');
    }
  });
});

describe('Powered by OpalSwift: documents', () => {
  it('every PDF maker draws the line', () => {
    const makers = SERVER_FILES.filter((path) => /PDFDocument\.create\(|new jsPDF\(|new PDFDocument\(/.test(read(path)));
    expect(makers.length).toBeGreaterThan(0);
    for (const path of makers) {
      expect(read(path), `${path} makes a PDF without "Powered by OpalSwift"`).toMatch(/poweredBy/);
    }
  });

  it("the PDF's embedded logo is the one emails link to", () => {
    const data = read('supabase/functions/_shared/contract-pdf/opalswift-logo-data.ts');
    const base64 = data.match(/"([A-Za-z0-9+/=]{100,})"/)?.[1];
    const served = readFileSync(join(REPO, 'apps/marketing/public', OPALSWIFT_LOGO_URL.split('/').pop()!)).toString('base64');
    expect(base64).toBe(served);
  });

  it("studio pages carry it in the footer (quotes, forms, pay and enrol pages)", () => {
    const layout = read('apps/web/src/layouts/AppLayout.tsx');
    expect(layout).toMatch(/<footer[\s\S]*<PoweredByOpalSwift \/>[\s\S]*<\/footer>/);
  });

  it('print pages carry it, apart from the lawyer pack (OpalSwift\'s own, not a studio document)', () => {
    const printPages = sourceFiles('apps/web/src').filter((path) => /window\.print\(/.test(read(path)));
    for (const path of printPages) {
      if (path.endsWith('pages/LegalPackPrintPage.tsx')) continue;
      expect(read(path), `${path} prints without "Powered by OpalSwift"`).toMatch(/PoweredByOpalSwift/);
    }
  });
});
