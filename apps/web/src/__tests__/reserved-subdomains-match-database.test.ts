/**
 * Prevention for the 26 Dec 2026 bug: www.opalswift.com showed an empty studio page.
 *
 * Why it wasn't caught: the reserved names were kept in three places (the database's
 * is_reserved_subdomain(), the app and the Worker) with nothing checking that they agree,
 * and nothing checked what OpalSwift's own names under opalswift.com actually show.
 * The app's copy had drifted to 12 of the database's 50 names.
 *
 * This guard covers the kind: the app's one list (also used by the Worker) must hold every
 * name the database reserves, read from the newest migration that defines the function,
 * and nothing beyond it except local dev hosts. No other copy of the list may appear in
 * apps/web (src or worker).
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { RESERVED_SUBDOMAINS } from '../lib/reservedSubdomains';
import { apexRedirectUrl } from '../../worker/apexRedirect';

const ROOT = resolve(__dirname, '../../../..');
const MIGRATIONS = join(ROOT, 'supabase/migrations');
const LOCAL_ONLY = new Set(['127', '0']);

function databaseReservedNames(): string[] {
  const defining = readdirSync(MIGRATIONS)
    .filter((f) => f.endsWith('.sql'))
    .sort()
    .map((f) => readFileSync(join(MIGRATIONS, f), 'utf8'))
    .filter((sql) => /CREATE OR REPLACE FUNCTION\s+(public\.)?is_reserved_subdomain\s*\([^)]*\)[\s\S]*?ARRAY\[/i.test(sql));
  expect(defining.length, 'a migration defines is_reserved_subdomain').toBeGreaterThan(0);
  const sql = defining[defining.length - 1];
  const body = sql.slice(sql.search(/FUNCTION\s+(public\.)?is_reserved_subdomain/i));
  const array = body.slice(body.indexOf('ARRAY['), body.indexOf(']', body.indexOf('ARRAY[')));
  const noComments = array.replace(/--[^\n]*/g, '');
  return [...noComments.matchAll(/'([^']+)'/g)].map((m) => m[1]);
}

function filesUnder(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === '__tests__' ? [] : filesUnder(path);
    return /\.(ts|tsx)$/.test(name) ? [path] : [];
  });
}

describe('reserved names: one list, the same as the database', () => {
  it('the app list holds exactly the database names plus local dev hosts', () => {
    const db = new Set(databaseReservedNames());
    const app = new Set([...RESERVED_SUBDOMAINS].filter((n) => !LOCAL_ONLY.has(n)));
    expect([...db].filter((n) => !app.has(n)), 'reserved in the database, missing in the app').toEqual([]);
    expect([...app].filter((n) => !db.has(n)), 'reserved in the app only').toEqual([]);
  });

  it('every reserved name except app opens the website, never a studio page', () => {
    for (const name of RESERVED_SUBDOMAINS) {
      expect(apexRedirectUrl(`https://${name}.opalswift.com/x`, 'opalswift.com'), name).toBe(
        name === 'app' ? null : 'https://opalswift.com/x',
      );
    }
  });

  it('no second copy of the list in the app or the Worker', () => {
    const web = resolve(__dirname, '../..');
    const copies = [...filesUnder(join(web, 'src')), ...filesUnder(join(web, 'worker'))]
      .filter((f) => !f.endsWith('reservedSubdomains.ts'))
      // A list that holds both www and api is a copy of the reserved names. (A studio's own domain
      // skipping just www/app, as in studioDisplayName.ts, is a different rule.)
      .filter((f) => /\[[^\]]*'www'[^\]]*'api'[^\]]*\]/.test(readFileSync(f, 'utf8')));
    expect(copies.map((f) => f.slice(web.length + 1))).toEqual([]);
  });
});
