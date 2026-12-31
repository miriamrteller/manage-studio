/**
 * #1300: quote emails were sent but never saved in notification_log. The insert in
 * send-notification wrote `recipient_family_member_id`, a column notification_log has never
 * had, so PostgREST refused the whole row (400), and the ignored `error` hid it.
 *
 * Every key that send-notification writes to notification_log must be a column of that table.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = resolve(__dirname, '../../../..');
const src = readFileSync(resolve(root, 'supabase/functions/send-notification/index.ts'), 'utf8');
const types = readFileSync(resolve(root, 'packages/shared/src/database.types.ts'), 'utf8');

const columns = (() => {
  const m = types.match(/\n {6}notification_log: \{\n {8}Row: \{\n([\s\S]*?)\n {8}\}/);
  if (!m) throw new Error('notification_log not found in database.types');
  return new Set([...m[1].matchAll(/^ {10}([a-z_0-9]+)\??:/gm)].map((c) => c[1]));
})();

/** The top-level keys of each `.from("notification_log").insert({ ... })` object. */
function insertedKeys(): string[][] {
  const out: string[][] = [];
  for (const m of src.matchAll(/\.from\(["']notification_log["']\)\s*\.insert\(\{/g)) {
    let depth = 1;
    let i = (m.index ?? 0) + m[0].length;
    let body = '';
    for (; i < src.length && depth > 0; i++) {
      const ch = src[i];
      if (ch === '{') depth++;
      else if (ch === '}') depth--;
      if (depth === 1 && ch !== '}') body += ch;
      else if (depth > 1) body += ' ';
    }
    out.push([...body.matchAll(/(?:^|[,\n])\s*([a-z_0-9]+)\s*[:,\n]/g)].map((k) => k[1]));
  }
  return out;
}

describe('send-notification saves every email in notification_log (#1300)', () => {
  it('finds the inserts', () => {
    expect(insertedKeys().length).toBeGreaterThanOrEqual(3);
  });

  it('writes only columns that notification_log has', () => {
    const unknown = insertedKeys().flat().filter((k) => !columns.has(k));
    expect(unknown).toEqual([]);
  });

  it('looks at the error of the main insert instead of ignoring it', () => {
    expect(src).toMatch(/const \{ error: logInsertError \} = await supabase\.from\("notification_log"\)\.insert/);
    expect(src).toMatch(/if \(logInsertError\)/);
  });
});
