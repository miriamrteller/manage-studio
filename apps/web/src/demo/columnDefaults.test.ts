import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { FakeSupabaseClient } from './fakeSupabase';
import { hooks } from './extensions';
import { TABLE_DEFAULTS } from './tableDefaults.generated';

const MIGRATIONS = join(__dirname, '../../../../supabase/migrations');

/** A column's default on public.offerings after every migration, as written in SQL. */
function databaseDefault(column: string): string | undefined {
  let value: string | undefined;
  for (const file of readdirSync(MIGRATIONS).filter((f) => f.endsWith('.sql')).sort()) {
    const sql = readFileSync(join(MIGRATIONS, file), 'utf8').replace(/--.*$/gm, '');
    const table = /CREATE TABLE (?:IF NOT EXISTS )?(?:public\.)?offerings \(([\s\S]*?)\n\);/i.exec(sql)?.[1];
    const statements = [...sql.matchAll(/ALTER TABLE (?:IF EXISTS )?(?:ONLY )?(?:public\.)?offerings\b([\s\S]*?);/gi)].map((m) => m[1]);
    for (const text of [...(table ? [table] : []), ...statements]) {
      const set = new RegExp(`\\b${column}\\b[^,;]*?\\bDEFAULT\\s+('[^']*'|[\\w.]+)`, 'i').exec(text);
      if (set) value = set[1];
    }
  }
  return value?.replace(/^'|'$/g, '');
}

// Bug, 27 Dec 2026: a class added in the dance example showed nowhere. The app leaves
// offering_type out (the database fills in 'class'), and the example studio's
// in-browser database didn't.
describe('example studio inserts get the database’s column defaults', () => {
  it('a class saved without offering_type is a class', async () => {
    const c = new FakeSupabaseClient({ tables: { offerings: [] }, rpcs: {}, functions: {}, hooks });
    await c.from('offerings').insert({ tenant_id: 't', name: 'Ballet for beginners', offering_type: undefined });
    expect(c.db.offerings[0]).toMatchObject({ offering_type: 'class', status: 'active', is_public: true });
  });

  it('keeps what the app did send', async () => {
    const c = new FakeSupabaseClient({ tables: { offerings: [] }, rpcs: {}, functions: {}, hooks });
    await c.from('offerings').insert({ tenant_id: 't', name: 'Gel manicure', offering_type: 'appointment', is_public: false });
    expect(c.db.offerings[0]).toMatchObject({ offering_type: 'appointment', is_public: false });
  });

  it('only fills in columns the migrations default', () => {
    expect(Object.keys(TABLE_DEFAULTS.offerings)).toContain('offering_type');
  });

  // Bug, 28 Dec 2026: a service added and paid for in an example studio said "Awaiting form",
  // because forms became off by default in the database (20261111113000) but not here.
  it('has the same defaults as the database after every migration', () => {
    for (const [column, value] of Object.entries(TABLE_DEFAULTS.offerings)) {
      if (value === null) continue;
      expect(databaseDefault(column), column).toBe(String(value));
    }
  });
});
