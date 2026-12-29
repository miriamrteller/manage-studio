/**
 * Prevention for the "Sending…" bug (PR #993, 25 Dec 2026). The browser's requests to
 * Supabase sign-in had no time limit, so a slow or lost reply could leave "Sending…" on a
 * sign-in screen for good. #993 gave every sign-in request a 30-second limit, in the one
 * place the app talks to Supabase (`lib/supabase.ts`).
 *
 * Why it wasn't caught: nothing said that requests from the app must be able to end, and a
 * second Supabase client, or a hand-made `fetch`, would skip the limit without anyone
 * noticing.
 *
 * This test checks that:
 * - only `lib/supabase.ts` makes a Supabase client, and it uses the time-limited fetch;
 * - no other file calls `fetch(` itself, except the few named below (with the reason).
 * Run: pnpm -C apps/web test request-timeout-guard
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC = resolve(__dirname, '..');
const SKIPPED_DIRS = new Set(['node_modules', '__tests__', 'test', 'demo']);

/**
 * Hand-made requests to Edge Functions with a waiver token (the Supabase client can't send
 * that header). They aren't sign-in requests: the Edge Function's own time limit ends them.
 * A new file here needs a reason; prefer `supabase.functions.invoke`.
 */
const RAW_FETCH_ALLOWED = new Set([
  'features/jobs/services/jobNextStepService.ts',
  'features/crm/components/TrialWaiver.tsx',
  'pages/EnrolCompletePage.tsx',
  'lib/supabase.ts',
  // Downloads receipt files from short-lived signed storage links (no Supabase request): each
  // ends with the link; a failed one is tried again, then named on screen and in the file's list.
  'features/finance-admin/receipts/receiptsDownload.ts',
  // The page's own question about the studio, a script that runs before the app is here. The app
  // waits 4 seconds for its answer at most, then asks for itself (page-studio.test.tsx).
  'lib/pageStudio.ts',
]);

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return SKIPPED_DIRS.has(name) ? [] : sourceFiles(full);
    if (!/\.(ts|tsx)$/.test(name) || /\.test\.(ts|tsx)$/.test(name) || name.endsWith('.d.ts')) return [];
    return [full];
  });
}

const stripComments = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
const files = sourceFiles(SRC).map((full) => ({
  rel: relative(SRC, full).replace(/\\/g, '/'),
  code: stripComments(readFileSync(full, 'utf8')),
}));

describe('every request to Supabase can end', () => {
  it('only lib/supabase.ts makes a Supabase client, with the time-limited fetch', () => {
    const makers = files.filter((f) => /\bcreateClient\s*\(/.test(f.code)).map((f) => f.rel);
    expect(makers).toEqual(['lib/supabase.ts']);
    const client = files.find((f) => f.rel === 'lib/supabase.ts')!.code;
    expect(client).toMatch(/global:\s*\{\s*fetch:[^}]*fetchWithAuthTimeout/);
  });

  it('no file calls fetch itself, except the named ones', () => {
    const raw = files.filter((f) => /(^|[^.\w$])fetch\s*\(/m.test(f.code)).map((f) => f.rel);
    expect(raw.filter((rel) => !RAW_FETCH_ALLOWED.has(rel))).toEqual([]);
  });
});
