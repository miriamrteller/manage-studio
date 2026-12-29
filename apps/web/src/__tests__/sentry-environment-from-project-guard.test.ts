import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

/**
 * Prevention for #283: dev Edge Function errors reached Sentry as "production" because the
 * environment had a hard-coded "production" default. Every file that builds a Sentry event or
 * calls Sentry.init must decide the environment from the Supabase project it talks to
 * (isLiveSupabaseUrl, the one place that knows the live project), never from a bare default.
 */
const root = resolve(__dirname, '../../../..');
const scanDirs = ['apps/web/src', 'supabase/functions', 'apps/marketing', 'packages/shared/src'];
const skip = /(node_modules|__tests__|\.test\.|email-dist|dist\/)/;

function files(dir: string): string[] {
  const out: string[] = [];
  let names: string[] = [];
  try {
    names = readdirSync(dir);
  } catch {
    return out;
  }
  for (const n of names) {
    const p = join(dir, n);
    if (skip.test(p)) continue;
    if (statSync(p).isDirectory()) out.push(...files(p));
    else if (/\.(m?[jt]sx?)$/.test(n)) out.push(p);
  }
  return out;
}

const senders = scanDirs
  .flatMap((d) => files(join(root, d)))
  .filter((f) => {
    const src = readFileSync(f, 'utf8');
    // Builds an event with an environment, or initialises the SDK with one.
    return /\benvironment\s*:\s*[^,\n]+/.test(src) && /sentry/i.test(src);
  })
  .map((f) => relative(root, f));

describe('Sentry environment comes from the Supabase project (#283 prevention)', () => {
  it('finds the Sentry senders', () => {
    expect(senders).toEqual(
      expect.arrayContaining(['apps/web/src/lib/monitoring/index.ts', 'supabase/functions/_shared/monitoring.ts']),
    );
  });

  it.each(senders)('%s decides the environment with isLiveSupabaseUrl', (file) => {
    const src = readFileSync(join(root, file), 'utf8');
    expect(src).toMatch(/isLiveSupabaseUrl\(/);
    // No `|| "production"` / `?? 'production'` fallback for the environment.
    expect(src).not.toMatch(/ENVIRONMENT["')\]]*\s*(\|\||\?\?)\s*["']production["']/);
  });
});
