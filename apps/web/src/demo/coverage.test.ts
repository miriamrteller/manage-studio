/**
 * The website's "Try it" example studios must keep up with the app (owner, 26 Dec 2026).
 *
 * Every RPC and Edge Function the app's screens call either has an in-browser version in
 * the demo, or is named in not-in-demo.json (things a visitor can't try: platform pages,
 * provider keys, imports…). A new feature that calls something new fails here until it gets
 * an in-browser version (with made-up data) or a line in that list saying why not.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { baseRpcs } from './rpcs';
import { extraFunctions, extraRpcs } from './extensions';
import { danceFunctions, danceRpcs } from './dance';
import { leadFunctions, leadRpcs } from './leads';
import { setupFunctions, setupRpcs } from './setup';
import { baseFunctions } from './functions';
import { owedFunctions } from './owed';
import { scheduleRpcs } from './schedule';
import notInDemo from './not-in-demo.json';

const SRC = join(__dirname, '..');

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) {
      return ['demo', '__tests__', 'test', 'email-dist'].includes(name) ? [] : sourceFiles(path);
    }
    return /\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : [];
  });
}

function calledNames(): { rpcs: Map<string, string>; functions: Map<string, string> } {
  const rpcs = new Map<string, string>();
  const functions = new Map<string, string>();
  for (const file of sourceFiles(SRC)) {
    const text = readFileSync(file, 'utf8');
    const where = relative(SRC, file);
    for (const m of text.matchAll(/\.rpc\(\s*['"]([a-z][a-z0-9_]*)['"]/g)) if (!rpcs.has(m[1])) rpcs.set(m[1], where);
    for (const m of text.matchAll(/functions\.invoke\(\s*['"]([a-z][a-z0-9-]*)['"]/g)) if (!functions.has(m[1])) functions.set(m[1], where);
  }
  return { rpcs, functions };
}

const demoRpcs = new Set(Object.keys({ ...baseRpcs, ...extraRpcs, ...danceRpcs, ...leadRpcs, ...setupRpcs, ...scheduleRpcs }));
const demoFunctions = new Set(
  Object.keys({ ...baseFunctions, ...extraFunctions, ...danceFunctions, ...leadFunctions, ...setupFunctions, ...owedFunctions }),
);
const listed = {
  rpcs: new Set(Object.values(notInDemo.rpcs).flat() as string[]),
  functions: new Set(Object.values(notInDemo.functions).flat() as string[]),
};

describe('Try it example studios keep up with the app', () => {
  const called = calledNames();

  it('every RPC the app calls is in the demo, or listed in not-in-demo.json with a reason', () => {
    const missing = [...called.rpcs].filter(([name]) => !demoRpcs.has(name) && !listed.rpcs.has(name));
    expect(missing.map(([name, file]) => `${name} (${file})`)).toEqual([]);
  });

  it('every Edge Function the app calls is in the demo, or listed in not-in-demo.json with a reason', () => {
    const missing = [...called.functions].filter(([name]) => !demoFunctions.has(name) && !listed.functions.has(name));
    expect(missing.map(([name, file]) => `${name} (${file})`)).toEqual([]);
  });

  it('not-in-demo.json lists only things the app still calls and the demo still lacks', () => {
    const stale = [
      ...[...listed.rpcs].filter((n) => demoRpcs.has(n) || !called.rpcs.has(n)),
      ...[...listed.functions].filter((n) => demoFunctions.has(n) || !called.functions.has(n)),
    ];
    expect(stale).toEqual([]);
  });
});
