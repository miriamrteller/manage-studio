/**
 * Bug: connecting Google Calendar signed the admin out (26 Dec 2026, PR #1020).
 *
 * A studio with a custom domain has two addresses (custom domain and
 * <subdomain>.opalswift.com), each with its own sign-in. After a trip away from the
 * studio (Google or SmugMug sign-in on app.<root>, a card page), the admin was sent to
 * the studio's DEFAULT address (tenantBaseUrl, which prefers the custom domain). An admin
 * who had started on the other address landed signed out, and the connection was lost.
 *
 * Why it wasn't caught: every test used a studio without a custom domain, where both
 * answers are the same address.
 *
 * Guard (the kind, not just this case): every Edge Function that sends an admin BACK to
 * the studio (a `studio_url` answer or a `returnBaseUrl`) must build it with
 * tenantReturnUrl / tenantReturnUrlFor, which keeps the address they started on.
 */
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const FUNCTIONS = resolve(__dirname, '../../../../supabase/functions');

function functionSources(): Array<{ name: string; src: string }> {
  return readdirSync(FUNCTIONS, { withFileTypes: true })
    .filter((d) => d.isDirectory() && !d.name.startsWith('_'))
    .map((d) => resolve(FUNCTIONS, d.name, 'index.ts'))
    .filter((p) => existsSync(p))
    .map((p) => ({ name: p.split('/').slice(-2, -1)[0], src: readFileSync(p, 'utf8') }));
}

const RETURN_MARKERS = /\bstudio_url\s*:|\breturnBaseUrl\s*:/;

describe('studio return keeps the sign-in (Google Calendar sign-out, 26 Dec 2026)', () => {
  const returning = functionSources().filter((f) => RETURN_MARKERS.test(f.src));

  it('finds the functions that send an admin back to the studio', () => {
    const names = returning.map((f) => f.name);
    expect(names).toEqual(
      expect.arrayContaining(['google-calendar-oauth-callback', 'smugmug-connection', 'platform-billing-card']),
    );
  });

  it.each(returning.map((f) => [f.name, f.src] as const))(
    '%s builds the return with tenantReturnUrl, never the default address',
    (_name, src) => {
      const lines = src.split('\n').filter((l) => RETURN_MARKERS.test(l));
      for (const line of lines) {
        expect(line, line.trim()).not.toMatch(/tenantBaseUrl(For)?\(/);
      }
      expect(src).toMatch(/tenantReturnUrl(For)?\(/);
    },
  );
});
