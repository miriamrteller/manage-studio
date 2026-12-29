import { afterEach, describe, expect, it } from 'vitest';
import { buildEvent, edgeEnvironment } from '../../../../supabase/functions/_shared/monitoring.ts';

// Issue #283: edge errors from the dev project were tagged "production" (the default when
// SENTRY_ENVIRONMENT is not set), so a dev-only failure kept a live Sentry issue open.
const saved = { ...process.env };
afterEach(() => {
  process.env = { ...saved };
});

describe('edge Sentry environment (#283)', () => {
  it('is development when the function runs in another Supabase project', () => {
    delete process.env.SENTRY_ENVIRONMENT;
    process.env.SUPABASE_URL = 'https://devprojectref.supabase.co';
    expect(edgeEnvironment()).toBe('development');
    expect(buildEvent(new Error('x'), 'google-calendar-oauth-start').environment).toBe('development');
  });

  it('is production on the live project', () => {
    delete process.env.SENTRY_ENVIRONMENT;
    process.env.SUPABASE_URL = 'https://oogxajjanbyqhljxcmql.supabase.co';
    expect(edgeEnvironment()).toBe('production');
  });

  it('SENTRY_ENVIRONMENT still wins when set', () => {
    process.env.SENTRY_ENVIRONMENT = 'staging';
    process.env.SUPABASE_URL = 'https://devprojectref.supabase.co';
    expect(edgeEnvironment()).toBe('staging');
  });
});
