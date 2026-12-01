/**
 * Ask OpalSwift searches an "app map" of the admin pages' wording
 * (supabase/functions/_shared/app-map.ts). It must match the app.
 * If this fails, run: node scripts/build-app-map.mjs
 * Run: pnpm -C apps/web test assistant-app-map
 */
import { describe, expect, it } from 'vitest';
// @ts-expect-error -- plain .mjs build script without types
import { buildAppMapSource } from '../../../../scripts/build-app-map.mjs';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

describe('assistant app map', () => {
  it('matches the admin pages and their wording (run node scripts/build-app-map.mjs)', () => {
    const current = readFileSync(join(__dirname, '../../../../supabase/functions/_shared/app-map.ts'), 'utf8');
    expect(current === buildAppMapSource()).toBe(true);
  });
});
