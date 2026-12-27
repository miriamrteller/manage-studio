#!/usr/bin/env node
/**
 * Deploys the scheduling Edge Functions one at a time with retry.
 *
 * Why not a single `supabase functions deploy A && ... && Z` chain:
 * the CLI's bundler (JavaScriptCore) can exhaust memory when many deploys run
 * back-to-back, crashing with "MemoryExhaustion" (exit 2147483651). Deploying
 * sequentially keeps peak memory low. Each one retries with the shared rule in
 * scripts/ci/supabase-retry.mjs (waits as long as Supabase asks, at least 60 s).
 *
 * verify_jwt for each function is pinned in supabase/config.toml, so we deploy
 * without flags and let config govern.
 *
 * Functions import the tracked repo-root `../../../packages/edge-runtime/...`
 * directly, so no `supabase/packages` junction is needed on any platform. If an
 * old checkout still has that junction, delete it — it is gitignored and stale.
 */
import { runWithRetry } from './ci/supabase-retry.mjs';

const FUNCTIONS = [
  'prepare-booking-checkout',
  'get-available-slots',
  'expire-scheduling-holds',
  'google-calendar-oauth-start',
  'google-calendar-oauth-callback',
  'google-calendar-disconnect',
  'google-calendar-freebusy',
  'google-calendar-sync-event',
  'change-booking',
  // Redeployed because they bundle the shared finalise-payment.ts (Google Calendar sync hook).
  'handle-payment-event',
  'record-payment',
];

async function deployOne(name) {
  console.log(`\n>>> deploying ${name}`);
  const res = await runWithRetry(['functions', 'deploy', name], { label: name });
  return res.code === 0;
}

const failed = [];
for (const fn of FUNCTIONS) {
  // eslint-disable-next-line no-await-in-loop
  const ok = await deployOne(fn);
  if (!ok) failed.push(fn);
}

if (failed.length) {
  console.error(`\nFAILED to deploy: ${failed.join(', ')}`);
  process.exit(1);
}
console.log('\nAll scheduling functions deployed.');
