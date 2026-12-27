import { FEATURE_DEFINITIONS } from './featureDefinitions.generated';

/** The tenant columns private.tenant_default_features reads. */
export interface FeatureTenant {
  skin?: string | null;
  payment_flow?: string | null;
  teaches_classes?: boolean | null;
  family_accounts?: boolean | null;
  client_booking?: boolean | null;
  sports_fitness?: boolean | null;
  enabled_features?: string[] | null;
}

/**
 * The features an example studio has: what a real studio like it gets by default, plus the
 * seed's own list (features a studio switches on itself, such as Ask OpalSwift).
 *
 * Mirrors private.tenant_default_features (latest: 20261224215002_trial_end_access.sql) for
 * a studio on its trial, which has the full plan (owner, 23 Dec 2026: one plan, everything
 * included). The definitions are generated from the database, so a new feature reaches the
 * example studios without anyone adding it to a seed.
 */
export function demoFeatures(t: FeatureTenant): string[] {
  const flow = t.payment_flow ?? '';
  const gateOpen: Record<string, boolean> = {
    recurring: flow === 'recurring' || flow === 'both',
    project: flow === 'project' || flow === 'both',
    teaches_classes: Boolean(t.teaches_classes),
    family_accounts: Boolean(t.family_accounts),
    client_booking: Boolean(t.client_booking),
    sports_fitness: Boolean(t.sports_fitness),
  };
  const defaults = FEATURE_DEFINITIONS.filter(
    ([, , skin, gate]) => (skin === null || skin === t.skin) && (gate === null || gateOpen[gate] === true),
  ).map(([key]) => key);
  return [...new Set([...defaults, ...(t.enabled_features ?? [])])].sort();
}
