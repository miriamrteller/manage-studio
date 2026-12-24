/**
 * Tenant links must be derived from tenants.subdomain, never from APP_URL.
 *
 * APP_URL is a single platform-wide value. Six tenant-facing links were once
 * built from it, which meant a second studio's parents would receive emails
 * pointing at the first studio's site. These tests keep that from coming back:
 * the source assertion at the bottom fails if any new parent-facing link starts
 * using APP_URL again.
 */
import { describe, expect, it, beforeAll, afterAll } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { resolve, join } from 'node:path';
import {
  tenantBaseUrl,
  appRootDomain,
  normaliseCustomDomain,
  platformAppUrl,
} from '../../../../supabase/functions/_shared/tenant-url.ts';
import { SMUGMUG_CALLBACK_PATH } from '@shared/appPaths';

const FUNCTIONS_DIR = resolve(__dirname, '../../../../supabase/functions');

const OLD = { root: process.env.APP_ROOT_DOMAIN, app: process.env.APP_URL };
beforeAll(() => {
  process.env.APP_ROOT_DOMAIN = 'opalswift.com';
  process.env.APP_URL = 'https://app.opalswift.com';
});
afterAll(() => {
  process.env.APP_ROOT_DOMAIN = OLD.root;
  process.env.APP_URL = OLD.app;
});

describe('tenant base URL with a custom domain', () => {
  it('prefers the custom domain when the tenant has one', () => {
    expect(
      tenantBaseUrl({ subdomain: 'creativeballet', custom_domain: 'app.creativeballetacademy.com' }),
    ).toBe('https://app.creativeballetacademy.com');
  });

  it('falls back to the subdomain when there is no custom domain', () => {
    expect(tenantBaseUrl({ subdomain: 'creativeballet', custom_domain: null })).toBe(
      'https://creativeballet.opalswift.com',
    );
    expect(tenantBaseUrl({ subdomain: 'creativeballet', custom_domain: '  ' })).toBe(
      'https://creativeballet.opalswift.com',
    );
  });

  it('normalises a pasted URL to a bare host', () => {
    expect(normaliseCustomDomain('https://App.CreativeBalletAcademy.com:443/enrol')).toBe(
      'app.creativeballetacademy.com',
    );
    expect(normaliseCustomDomain(null)).toBeNull();
  });

  it('still requires a subdomain', () => {
    expect(() => tenantBaseUrl({ subdomain: null, custom_domain: 'app.example.com' })).toThrow();
  });
});

describe('tenant base URL', () => {
  it('builds a per-tenant origin from the subdomain', () => {
    expect(tenantBaseUrl('creativeballet')).toBe('https://creativeballet.opalswift.com');
    expect(tenantBaseUrl('belladance')).toBe('https://belladance.opalswift.com');
  });

  it('gives different tenants different origins — the whole point', () => {
    expect(tenantBaseUrl('creativeballet')).not.toBe(tenantBaseUrl('belladance'));
  });

  it('refuses to build a link without a subdomain', () => {
    expect(() => tenantBaseUrl('')).toThrow();
    expect(() => tenantBaseUrl(null)).toThrow();
  });

  it('derives the root domain from a legacy tenant-specific APP_URL', () => {
    delete process.env.APP_ROOT_DOMAIN;
    process.env.APP_URL = 'https://creativeballet.opalswift.com';
    expect(appRootDomain()).toBe('opalswift.com');
    process.env.APP_ROOT_DOMAIN = 'opalswift.com';
    process.env.APP_URL = 'https://app.opalswift.com';
  });
});

describe('platformAppUrl', () => {
  it('rejects a wildcard — it is concatenated with a path, and OAuth needs an exact match', () => {
    process.env.APP_URL = 'https://*.opalswift.com';
    expect(() => platformAppUrl()).toThrow(/wildcard/i);
    process.env.APP_URL = 'https://app.opalswift.com';
  });

  it('throws when unset rather than producing "undefined/path"', () => {
    delete process.env.APP_URL;
    expect(() => platformAppUrl()).toThrow(/not configured/i);
    process.env.APP_URL = 'https://app.opalswift.com';
  });
});

describe('APP_URL is confined to OAuth redirect URIs', () => {
  it('the SmugMug callback path is the fixed one photographers register', () => {
    expect(SMUGMUG_CALLBACK_PATH).toBe('/admin/setup/integrations/smugmug/callback');
  });

  function edgeFiles(dir: string, out: string[] = []): string[] {
    for (const name of readdirSync(dir)) {
      if (name === 'email-dist' || name === '__tests__') continue;
      const p = join(dir, name);
      if (statSync(p).isDirectory()) edgeFiles(p, out);
      else if (p.endsWith('.ts')) out.push(p);
    }
    return out;
  }

  it('no Edge Function builds a non-OAuth link from APP_URL', () => {
    const offenders: string[] = [];
    for (const file of edgeFiles(FUNCTIONS_DIR)) {
      // Comments legitimately quote `${APP_URL}/...` while explaining the rule.
      // Scan code only — otherwise the documentation trips its own guard.
      const src = readFileSync(file, 'utf8')
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/^\s*\/\/.*$/gm, '');
      for (const m of src.matchAll(/\$\{APP_URL\}([^\s`"']*)/g)) {
        const path = m[1];
        // OAuth redirect URIs are the legitimate uses: Google Calendar, and the fixed
        // SmugMug callback every photographer registers with SmugMug.
        if (path.includes('/admin/setup/integrations/google/callback')) continue;
        if (path === '${SMUGMUG_CALLBACK_PATH}' || path.includes('/admin/setup/integrations/smugmug/callback')) continue;
        offenders.push(`${file.replace(FUNCTIONS_DIR, '')} → \${APP_URL}${path}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  // 24 Dec 2026: send-admin-enrolment-link, send-admin-waiver-link, send-job-contract-link,
  // the payment reminders and Invoice4U's return address still built clients' links from
  // APP_URL (the platform address) through a variable or a helper, a form the check above
  // didn't see. The whole kind: only the OAuth redirect URIs may read APP_URL at all.
  it('only the OAuth redirect URIs read APP_URL, in any form', () => {
    const OAUTH_ONLY = new Set([
      '/google-calendar-oauth-start/index.ts',
      '/google-calendar-oauth-callback/index.ts',
      '/smugmug-connection/index.ts',
      // The helper itself: it derives the root domain from a legacy APP_URL and guards platformAppUrl().
      '/_shared/tenant-url.ts',
    ]);
    const offenders: string[] = [];
    for (const file of edgeFiles(FUNCTIONS_DIR)) {
      const rel = file.replace(FUNCTIONS_DIR, '').split('\\').join('/');
      if (OAUTH_ONLY.has(rel)) continue;
      const src = readFileSync(file, 'utf8')
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/^\s*\/\/.*$/gm, '');
      if (/(Deno\.env\.get|getEnv)\(\s*["'`]APP_URL["'`]\s*\)|platformAppUrl\(/.test(src)) offenders.push(rel);
    }
    expect(offenders, 'build client links with tenantBaseUrlFor(service, tenantId)').toEqual([]);
  });
});
