/**
 * Bug #976 (25 Dec 2026): every Edge Function that loads the payments registry logged
 * "Deno.core.runMicrotasks() is not supported in this environment" as an UncaughtException
 * when its isolate shut down. Cause: Stripe was imported from esm.sh with ?target=deno,
 * a build that pulls the old deno.land/std@0.177.1/node shims, whose process object calls
 * Deno.core.runMicrotasks() (no longer in the Edge Runtime).
 *
 * Guard: Edge Function code imports npm packages with npm: (native Node compatibility),
 * never an esm.sh ?target=deno build or deno.land/std's node/ shims.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = resolve(__dirname, '../../../..');
const functionsDir = resolve(root, 'supabase/functions');

function files(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) {
      if (name !== 'node_modules') files(p, out);
    } else if (/\.(ts|tsx|js|mjs)$/.test(name) && !/\.(test|spec)\.[jt]sx?$/.test(name)) out.push(p);
  }
  return out;
}

const NODE_SHIM = /from\s+["'](https:\/\/esm\.sh\/[^"']*[?&]target=deno(?![a-z])[^"']*|https:\/\/deno\.land\/std@[^/"']+\/node\/[^"']*)["']/g;

describe('Edge Functions load no old Node shims (bug #976)', () => {
  it('the pattern catches both kinds of import', () => {
    expect('import Stripe from "https://esm.sh/stripe@14.21.0?target=deno";'.match(NODE_SHIM)).not.toBeNull();
    expect('import { Buffer } from "https://deno.land/std@0.177.1/node/buffer.ts";'.match(NODE_SHIM)).not.toBeNull();
    expect('import Stripe from "npm:stripe@14.21.0";'.match(NODE_SHIM)).toBeNull();
    expect('import x from "https://esm.sh/x@1?target=denonext";'.match(NODE_SHIM)).toBeNull();
  });

  it('no Edge Function code imports esm.sh ?target=deno or deno.land/std node shims', () => {
    const bad: string[] = [];
    for (const file of files(functionsDir)) {
      for (const m of readFileSync(file, 'utf8').matchAll(NODE_SHIM)) bad.push(`${relative(root, file)}: ${m[1]}`);
    }
    expect(bad, `Use npm:<package> instead:\n${bad.join('\n')}`).toEqual([]);
  });
});
