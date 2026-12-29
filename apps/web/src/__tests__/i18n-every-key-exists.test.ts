/**
 * Bug, 29 Dec 2026: Clients > Notifications showed "pages.notifications.family_column" as a
 * column's heading, in every studio since July: the page used words nobody had written. Others
 * had only an English text inside the code, so Hebrew screens showed English. Every wording key
 * the app names must be in the translation files (i18n-parity.test.ts then needs both languages).
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import en from '@/i18n/en.json';

const SRC = join(__dirname, '..');
/** formatDuration reads the shared wording (packages/shared), which its own test covers. */
const OTHER_WORDING = ['lib/formatDuration.ts'];

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return ['__tests__', 'test', 'email-dist'].includes(name) ? [] : sources(path);
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : [];
  });
}

/** Full keys written out in a t('…') call, or either one of t(yes ? '…' : '…'). */
const KEY = String.raw`(['"])([a-z][\w-]*(?:\.[\w-]+)+)\N`;
const key = (n: number) => KEY.replace('\\N', `\\${n}`);
const CALL = new RegExp(String.raw`(?<![\w.])(?:i18n\.)?t\(\s*(?:${key(1)}|[^'"()?]*\?\s*${key(3)}\s*:\s*${key(5)})`, 'g');
const keysIn = (source: string) => [...source.matchAll(CALL)].flatMap((m) => [m[2], m[4], m[6]]).filter((k) => k !== undefined);

function written(key: string): boolean {
  const find = (k: string) => k.split('.').reduce<unknown>((o, part) => (o as Record<string, unknown> | undefined)?.[part], en);
  return [key, `${key}_one`, `${key}_other`].some((k) => find(k) !== undefined);
}

describe('every wording key the app names is written', () => {
  it('no screen can show a bare key', () => {
    const missing = sources(SRC).flatMap((path) => {
      const file = relative(SRC, path).replace(/\\/g, '/');
      return OTHER_WORDING.includes(file) ? [] : keysIn(readFileSync(path, 'utf8')).filter((key) => !written(key)).map((key) => `${key} (${file})`);
    });
    expect([...new Set(missing)]).toEqual([]);
  });

  it('the check finds a missing key', () => {
    expect(keysIn("<th>{t('pages.notifications.no_such_column')}</th>").filter((k) => !written(k))).toHaveLength(1);
    expect(keysIn("t(classes ? 'pages.none.a' : 'pages.none.b')")).toEqual(['pages.none.a', 'pages.none.b']);
  });
});
