// @vitest-environment node
/**
 * Every colour class the app writes must make CSS.
 *
 * Why the dark writing on buttons (26 Dec 2026, dark-writing-on-buttons.test.ts) wasn't caught:
 * Tailwind makes no CSS, and gives no warning, for a class name its config doesn't know
 * (text-primary-foreground, border-border, bg-surface, bg-error-light) or for an /opacity
 * modifier on a plain var() colour (bg-primary/10). The class quietly does nothing, so lint,
 * types and tests all pass. This reads every colour-like class in apps/web/src, builds the
 * app's CSS for them (Tailwind plus index.css and the files it imports) and fails on any that
 * made no rule. Fix a failure by using a colour that exists, or by adding it once in
 * tailwind.config.js (pointing at the app's own --color-* token).
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import postcss from 'postcss';
import tailwind from 'tailwindcss';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const loadConfig = require('tailwindcss/loadConfig') as (p: string) => Record<string, unknown>;
const webRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const srcRoot = path.join(webRoot, 'src');

/** CSS property names and other words that match the pattern but are not classes. */
const NOT_CLASSES = new Set([
  'accent-color',
  'border-box',
  'border-color',
  'border-image-source',
  'fill-in',
  'from-image',
  'text-decoration',
  'text-shadow',
]);

const COLOUR_CLASS =
  /(?<=^|[\s"'`{])(?:[a-z0-9-]+:)*(-?(?:text|bg|border(?:-[xytblrse])?|ring|ring-offset|outline|divide|fill|stroke|from|via|to|placeholder|decoration|accent|caret|shadow)-[a-z][a-z0-9-]*(?:\/\d+)?)(?=$|[\s"'`}])/g;

function sourceFiles(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) {
      if (name !== '__tests__') sourceFiles(full, out);
    } else if (/\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name)) {
      out.push(full);
    }
  }
  return out;
}

/** index.css with its @import files inlined (the app's own plain CSS classes count too). */
function appCss(): string {
  const index = readFileSync(path.join(srcRoot, 'index.css'), 'utf8');
  return index.replace(/@import\s+['"](.+?)['"];/g, (_, rel: string) => readFileSync(path.join(srcRoot, rel), 'utf8'));
}

describe('colour classes make CSS', () => {
  it('every colour class in the app exists', async () => {
    const used = new Map<string, string>();
    for (const file of sourceFiles(srcRoot)) {
      for (const m of readFileSync(file, 'utf8').matchAll(COLOUR_CLASS)) {
        const cls = m[1];
        if (!NOT_CLASSES.has(cls) && !used.has(cls)) used.set(cls, path.relative(webRoot, file));
      }
    }
    expect(used.size).toBeGreaterThan(100);

    const config = loadConfig(path.join(webRoot, 'tailwind.config.js'));
    const { css } = await postcss([
      tailwind({ ...config, content: [{ raw: [...used.keys()].join(' '), extension: 'html' }] }),
    ]).process(appCss(), { from: undefined });

    const escape = (cls: string) => cls.replace(/[/.]/g, (c) => `\\${c}`);
    const missing = [...used]
      .filter(([cls]) => !new RegExp(`\\.${escape(cls).replace(/\\/g, '\\\\')}(?![\\w-])`).test(css))
      .map(([cls, file]) => `${cls}  (${file})`);
    expect(missing, 'These classes make no CSS, so they do nothing').toEqual([]);
  });
});
