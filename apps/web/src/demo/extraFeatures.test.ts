import { describe, expect, it } from 'vitest';
import { FakeSupabaseClient } from './fakeSupabase';
import { baseRpcs } from './rpcs';
import { groupStudioFeatures, type StudioFeature } from '@/features/settings/components/StudioFeatureSettings';
import * as ballet from './ballet/seed';

const { ADMIN_EMAIL, ADMIN_USER_ID, TENANT_ID } = ballet;

// Bug (28 Dec 2026, daily tester): the website's example studio showed "Your features couldn't
// be loaded" on Settings > Extra features, because the page's RPCs weren't in the demo.
describe('example studio: Settings > Extra features', () => {
  function client() {
    const tables = ballet.buildSeed();
    const c = new FakeSupabaseClient({ tables, rpcs: baseRpcs, functions: {} });
    c.setUser({ id: ADMIN_USER_ID, email: ADMIN_EMAIL });
    return { c, tables };
  }

  it('loads, with the Classes switches', async () => {
    const { c } = client();
    const { data, error } = await c.rpc('studio_feature_states', { p_tenant_id: TENANT_ID });
    expect(error).toBeNull();
    const sets = groupStudioFeatures(data as StudioFeature[]).map(([set]) => set);
    expect(sets).toContain('classes');
  });

  it('a switch turned off saves, and the feature leaves the studio until it is turned back on', async () => {
    const { c } = client();
    const states = (await c.rpc('studio_feature_states', { p_tenant_id: TENANT_ID })).data as StudioFeature[];
    const key = groupStudioFeatures(states).find(([set]) => set === 'classes')![1][0].feature_key;

    expect((await c.rpc('set_feature_optout', { p_tenant_id: TENANT_ID, p_feature_key: key, p_off: true })).error).toBeNull();
    const after = (await c.rpc('studio_feature_states', { p_tenant_id: TENANT_ID })).data as StudioFeature[];
    expect(after.find((f) => f.feature_key === key)?.is_on).toBe(false);
    expect((await c.rpc('get_tenant_features')).data).not.toContain(key);

    await c.rpc('set_feature_optout', { p_tenant_id: TENANT_ID, p_feature_key: key, p_off: false });
    expect((await c.rpc('get_tenant_features')).data).toContain(key);
  });

  it('the whole-area Classes switch saves to How you work', async () => {
    const { c, tables } = client();
    const { error } = await c.rpc('set_business_profile', { p_tenant_id: TENANT_ID, p_teaches_classes: false });
    expect(error).toBeNull();
    expect(tables.tenants[0].teaches_classes).toBe(false);
  });

  it('only the studio admin can see or change it', async () => {
    const { c } = client();
    c.setUser(null);
    expect((await c.rpc('studio_feature_states', { p_tenant_id: TENANT_ID })).error).not.toBeNull();
    expect((await c.rpc('set_business_profile', { p_tenant_id: TENANT_ID, p_teaches_classes: false })).error).not.toBeNull();
  });
});
