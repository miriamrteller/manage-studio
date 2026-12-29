import { describe, expect, it } from 'vitest';
import { demoFeatures } from './features';
import { FEATURE_DEFINITIONS } from './featureDefinitions.generated';
import * as photographer from './seed';
import * as ballet from './ballet/seed';
import * as appointments from './appointments/seed';
import * as therapist from './therapist/seed';
import * as trainer from './trainer/seed';

// Bug: the photographer example's Shoots page sent visitors to Clients, because its features
// were a hand-kept list that lacked quotes, while real studios also get their plan's defaults.
describe('example studios get the features a real studio like them has', () => {
  it('the photographer example has shoots and quotes without listing them', () => {
    const tenant = photographer.buildSeed().tenants[0];
    expect(tenant.enabled_features).not.toContain('billing:quotes.generate');
    expect(demoFeatures(tenant)).toContain('billing:quotes.generate');
  });

  it('each example has every default feature for its own setup, and none for another skin', () => {
    for (const demo of [photographer, ballet, appointments, therapist, trainer]) {
      const tenant = demo.buildSeed().tenants[0];
      const on = demoFeatures(tenant);
      for (const [key, , skin, gate] of FEATURE_DEFINITIONS) {
        if (skin && skin !== tenant.skin) expect(on, `${tenant.skin}: ${key}`).not.toContain(key);
        if (!skin && !gate) expect(on, `${tenant.skin}: ${key}`).toContain(key);
      }
    }
  });

  it('features a studio switches on itself stay off unless the example lists them', () => {
    const on = demoFeatures({ skin: 'beautician', payment_flow: 'both', client_booking: true });
    for (const [key, , , gate] of FEATURE_DEFINITIONS) if (gate === 'opt_in') expect(on).not.toContain(key);
  });
});
