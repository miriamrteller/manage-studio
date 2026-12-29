/**
 * "כתבו ל-hello@opalswift.com": the hyphen that joins a Hebrew prefix to an address
 * stays text, and the link opens the address itself, never "-hello@…". One rule
 * (packages/shared/src/markdownEmailLinks.ts) for everything that renders Markdown.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { Marked } from 'marked';
import { describe, expect, it } from 'vitest';
import { renderLegalHtml } from '@/legal/render';
import { markdownEmailLinks } from '@shared/markdownEmailLinks';

const REPO = resolve(__dirname, '../../../..');
const LEGAL = join(REPO, 'docs/legal');
const marked = new Marked({ gfm: true, async: false }, markdownEmailLinks);
const html = (md: string) => marked.parse(md) as string;
const linked = (page: string) => [...page.matchAll(/href="mailto:([^"?]*)/g)].map((m) => m[1]);

describe('email addresses in Markdown', () => {
  it.each([
    ['כתבו ל-hello@opalswift.com; הביטול', 'ל-<a href="mailto:hello@opalswift.com">hello@opalswift.com</a>; הביטול'],
    ['אלינו ב-**hello@opalswift.com**', 'ב-<strong><a href="mailto:hello@opalswift.com">hello@opalswift.com</a></strong>'],
    ['**דוא"ל**-hello@opalswift.com', '</strong>-<a href="mailto:hello@opalswift.com">hello@opalswift.com</a>'],
    ['write to -hello@opalswift.com', 'to -<a href="mailto:hello@opalswift.com">hello@opalswift.com</a>'],
  ])('keeps punctuation before the address out of the link: %s', (md, expected) => {
    expect(html(md)).toContain(expected);
  });

  it.each(['noa-levi@example.com', 'noa.levi+studio@my-studio.co.il', '_office@example.com'])(
    'leaves the address itself whole: %s',
    (address) => {
      expect(linked(html(`לכתוב ל-${address}`))).toEqual([address]);
      expect(linked(html(`Write to ${address}.`))).toEqual([address]);
    },
  );

  it('changes nothing else that starts with a hyphen', () => {
    const md = '- one\n- two\n\na - b, 5-10, `-x@y.com`\n\n---\n';
    expect(html(md)).toBe(new Marked({ gfm: true, async: false }).parse(md));
  });
});

describe('every legal text links to real addresses', () => {
  const docs = readdirSync(LEGAL).filter((name) => name.endsWith('.md'));

  it.each(docs)('%s', (name) => {
    const page = renderLegalHtml({ markdown: readFileSync(join(LEGAL, name), 'utf8'), missingLabels: [] });
    expect(linked(page).filter((address) => !/^[A-Za-z0-9_]/.test(address))).toEqual([]);
  });

  it('the Hebrew terms really hold an address after a hyphen', () => {
    const terms = readFileSync(join(LEGAL, '01-platform-terms.he.md'), 'utf8');
    expect(terms).toMatch(/[\u0590-\u05FF]-hello@opalswift\.com/);
    expect(linked(renderLegalHtml({ markdown: terms, missingLabels: [] })).length).toBeGreaterThan(1);
  });
});

it('everything that renders Markdown uses the shared rule', () => {
  const skipped = new Set(['node_modules', 'dist', 'email-dist', 'public', '__tests__', 'test', '.git']);
  const sources = (dir: string): string[] =>
    readdirSync(join(REPO, dir), { withFileTypes: true }).flatMap((entry) => {
      const path = `${dir}/${entry.name}`;
      if (entry.isDirectory()) return skipped.has(entry.name) ? [] : sources(path);
      return /\.(ts|tsx|js|mjs)$/.test(entry.name) ? [path] : [];
    });
  const renderers = ['apps', 'packages', 'supabase/functions', 'scripts', 'docs']
    .flatMap(sources)
    .map((path) => ({ path, code: readFileSync(join(REPO, path), 'utf8') }))
    .filter(({ code }) => /(from\s+|import\(|equire\()['"](npm:)?marked[@'"]/.test(code));
  expect(renderers.length).toBeGreaterThanOrEqual(5);
  const without = renderers.filter(({ code }) => {
    const made = code.match(/new Marked\(/g)?.length ?? 0;
    const withRule = code.match(/new Marked\([^;]*?markdownEmailLinks/g)?.length ?? 0;
    return made === 0 || made !== withRule || /\{[^}]*\bmarked\b[^}]*\}\s*(from|=)/.test(code);
  });
  expect(without.map(({ path }) => path)).toEqual([]);
});
