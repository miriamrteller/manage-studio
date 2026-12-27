// @vitest-environment node
/**
 * Bug (26 Dec 2026): "Add a way to pay" on Home showed dark writing on the purple button.
 * The button used text-primary-foreground, a name tailwind.config.js did not define, so
 * Tailwind made no CSS for it and the text kept the page's dark colour. The same was true
 * of every common design-system name (text-muted-foreground, border-border, text-destructive,
 * bg-card, bg-muted ...). This test makes sure each of them now turns into real CSS.
 */
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import postcss from 'postcss';
import tailwind from 'tailwindcss';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const loadConfig = require('tailwindcss/loadConfig') as (p: string) => Record<string, unknown>;
const configPath = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../tailwind.config.js');

async function cssFor(classes: string[]): Promise<string> {
  const config = loadConfig(configPath);
  const result = await postcss([
    tailwind({ ...config, content: [{ raw: classes.join(' '), extension: 'html' }], corePlugins: { preflight: false } }),
  ]).process('@tailwind utilities;', { from: undefined });
  return result.css;
}

const escape = (cls: string) => cls.replace(/[/:]/g, (c) => `\\${c}`);

describe('dark writing on buttons (26 Dec 2026)', () => {
  it('gives brand buttons their light "on brand" writing', async () => {
    const css = await cssFor(['text-primary-foreground']);
    expect(css).toMatch(/\.text-primary-foreground\s*\{[^}]*color:\s*var\(--color-on-primary-fill\)/);
  });

  it('makes CSS for every design-system colour name the app uses', async () => {
    const names = [
      'text-foreground',
      'text-muted-foreground',
      'text-primary-foreground',
      'text-destructive',
      'bg-background',
      'bg-card',
      'bg-muted',
      'bg-destructive',
      'border-border',
      'border-input',
      'border-destructive',
      'ring-ring',
      'bg-muted/40',
      'text-foreground/80',
    ];
    const css = await cssFor(names);
    for (const name of names) expect(css, name).toContain(`.${escape(name)}`);
  });
});
