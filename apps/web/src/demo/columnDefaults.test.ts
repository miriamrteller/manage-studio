import { describe, expect, it } from 'vitest';
import { FakeSupabaseClient } from './fakeSupabase';
import { COLUMN_DEFAULTS, hooks } from './extensions';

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
    expect(Object.keys(COLUMN_DEFAULTS.offerings)).toContain('offering_type');
  });
});
