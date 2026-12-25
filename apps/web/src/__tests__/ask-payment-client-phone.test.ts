/**
 * Bug 25 Dec 2026: "Ask for a payment" read `people.phone`, a column that doesn't exist.
 * PostgREST answered 400, the error was ignored, so the phone was always empty and the
 * sheet never offered WhatsApp. The phone lives in contact_preferences.whatsapp_number
 * (or the older people.emergency_contact_phone): one rule, in @/lib/personPhone.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PERSON_PHONE_SELECT, personPhoneFromRow } from '@/lib/personPhone';

const root = resolve(__dirname, '../../../..');
const types = readFileSync(resolve(root, 'packages/shared/src/database.types.ts'), 'utf8');
const askSource = readFileSync(resolve(root, 'apps/web/src/features/ask-payment/useAskChoices.ts'), 'utf8');

/** Column names of a table's Row type in the generated types. */
function rowColumns(table: string): Set<string> {
  const start = types.indexOf(`\n      ${table}: {\n        Row: {`);
  expect(start, `table ${table} in database.types.ts`).toBeGreaterThan(-1);
  const body = types.slice(start, types.indexOf('\n        }', start + 1));
  return new Set([...body.matchAll(/^ {10}([a-z_0-9]+)\??:/gm)].map((m) => m[1]));
}

describe('Ask for a payment: the client phone (bug 25 Dec 2026, people.phone)', () => {
  it('selects only columns that exist on people and contact_preferences', () => {
    const people = rowColumns('people');
    expect(people.has('phone')).toBe(false);
    const top = PERSON_PHONE_SELECT.replace(/\([^)]*\)/g, '').split(',').map((s) => s.trim()).filter(Boolean);
    for (const col of top) {
      if (col === 'contact_preferences') continue;
      expect(people.has(col), `people.${col}`).toBe(true);
    }
    expect(rowColumns('contact_preferences').has('whatsapp_number')).toBe(true);
  });

  it('reads the phone with the shared rule and never swallows the query error', () => {
    expect(askSource).not.toMatch(/select\(\s*['"`]phone['"`]\s*\)/);
    expect(askSource).toContain('PERSON_PHONE_SELECT');
    expect(askSource).toMatch(/if \(personError\) throw personError/);
  });

  it('prefers the WhatsApp number, then the older contact phone, else nothing', () => {
    expect(personPhoneFromRow({ contact_preferences: [{ whatsapp_number: ' 0501234567 ' }], emergency_contact_phone: '0521111111' })).toBe('0501234567');
    expect(personPhoneFromRow({ contact_preferences: { whatsapp_number: '' }, emergency_contact_phone: '0521111111' })).toBe('0521111111');
    expect(personPhoneFromRow({ contact_preferences: [] })).toBeNull();
    expect(personPhoneFromRow(null)).toBeNull();
  });
});
