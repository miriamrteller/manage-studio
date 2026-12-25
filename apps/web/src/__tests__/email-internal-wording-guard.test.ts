/**
 * Emails show only what people can use (bug 24 Dec 2026: the studio's "new document" email said
 * "Tax invoice" for a receipt, and showed the payment id, the raw provider name,
 * "School: <subdomain>", "No public invoice URL was stored" and the old product name).
 *
 * Why it wasn't caught: the email was written inline in English inside the Edge code, so no
 * wording check saw it (inline-wording-guard counts only Hebrew lines), and no test read it.
 *
 * This guard covers the kind, in every file that sends an email:
 * - the old product name, anywhere people can read it (code and translation files);
 * - internal labels (ids, provider codes, "School:", stored URLs);
 * - a document named in code as "tax invoice": the name comes from the type actually issued
 *   (supabase/functions/_shared/payments/document-word.ts) and the copy files.
 * Comments are not checked. Run: pnpm -C apps/web test email-internal-wording-guard
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const REPO = resolve(__dirname, '../../../..');
const SKIPPED_DIRS = new Set(['node_modules', 'email-dist', '__tests__', 'dist', 'fixtures']);

/** Not shown to anyone: the calendar file's producer id. */
const OLD_NAME_EXEMPT = new Set(['apps/web/src/features/scheduling/lib/calendarLinks.ts']);

const SENDS_EMAIL = /\b(sendHtmlEmail|sendRenderedEmail|sendLoggedAnnouncement|sendEmail)\(/;

const INTERNAL_LABELS: { name: string; pattern: RegExp }[] = [
  { name: 'an internal id label', pattern: /\b(Payment|Engagement|Tenant|Person|Order|Offering|Document) ID\b/ },
  { name: 'the raw provider label', pattern: /\bProvider:/ },
  { name: 'the old "School:" label', pattern: /\bSchool:/ },
  { name: 'a note about stored URLs', pattern: /\b(invoice|document) URL\b/i },
  { name: 'a hard-coded "tax invoice"', pattern: /\btax invoice\b(?![- ]receipt|[- ]credit)/i },
];

function files(dir: string, exts: RegExp): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    if (SKIPPED_DIRS.has(name)) continue;
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...files(full, exts));
    else if (exts.test(name) && !/\.(test|spec)\.tsx?$/.test(name) && !name.includes('generated') && name !== 'database.types.ts') {
      out.push(full);
    }
  }
  return out;
}

const rel = (f: string) => f.slice(REPO.length + 1);

/** The file without its comments (line, block and JSDoc). */
function code(text: string): string {
  return text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
}

describe('emails show only what people can use', () => {
  it('the old product name is gone from everything people read', () => {
    const roots = ['apps/web/src', 'packages/shared/src', 'supabase/functions'];
    const found: string[] = [];
    for (const root of roots) {
      for (const f of files(join(REPO, root), /\.(ts|tsx|json|astro)$/)) {
        if (OLD_NAME_EXEMPT.has(rel(f))) continue;
        const text = /\.json$/.test(f) ? readFileSync(f, 'utf8') : code(readFileSync(f, 'utf8'));
        text.split('\n').forEach((line, i) => {
          if (/Manage Studio/.test(line)) found.push(`${rel(f)}:${i + 1}: ${line.trim().slice(0, 120)}`);
        });
      }
    }
    expect(found, 'Say "OpalSwift", or the studio\'s own name.').toEqual([]);
  });

  it('no email-sending file writes internal labels or a hard-coded document name', () => {
    const found: string[] = [];
    for (const f of files(join(REPO, 'supabase/functions'), /\.ts$/)) {
      const text = code(readFileSync(f, 'utf8'));
      if (!SENDS_EMAIL.test(text)) continue;
      text.split('\n').forEach((line, i) => {
        if (/console\.|throw new|Error\(/.test(line)) return;
        for (const { name, pattern } of INTERNAL_LABELS) {
          if (pattern.test(line)) found.push(`${rel(f)}:${i + 1} (${name}): ${line.trim().slice(0, 120)}`);
        }
      });
    }
    expect(found, 'Write email wording in packages/shared/src/i18n/copy-*.json, and name documents with paymentDocumentWord().').toEqual([]);
  });

  it('the guard catches the bug it was written for', () => {
    const old = '<li><strong>Payment ID:</strong> x</li><p>A tax invoice was recorded.</p><p>No public invoice URL was stored</p>';
    const hits = INTERNAL_LABELS.filter(({ pattern }) => pattern.test(old)).map((l) => l.name);
    expect(hits).toEqual(['an internal id label', 'a note about stored URLs', 'a hard-coded "tax invoice"']);
    expect(INTERNAL_LABELS.some(({ pattern }) => pattern.test('Tax invoice-receipt'))).toBe(false);
  });
});
