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
import { DEMO_FUNCTIONS, DEMO_RPCS } from './handlers';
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

/**
 * "Not for visitors" means a visitor can't try it, not that the screen may break. An RPC read
 * when a screen opens (inside a useQuery) and listed as not for visitors shows the visitor an
 * error, as Settings > Extra features did (bug, 28 Dec 2026). Such a read is allowed only when
 * no visitor can reach the screen, or the screen shows nothing at all without it; say which.
 */
const READ_ON_OPEN_OUTSIDE_DEMO: Record<string, string> = {
  get_tenant_config_by_host: 'Only for studios on their own web address; the demo finds its studio another way.',
  platform_child_package: "Platform > Billing: OpalSwift's own pages, not in the demo menu.",
  platform_billing_overview: "Platform > Billing: OpalSwift's own pages, not in the demo menu.",
  custom_domain_enabled: 'The Own web address card hides itself when this has no answer.',
  get_named_lead_form: "A named form's own link; the example studios have no named forms to link to.",
};

function readOnOpen(): Map<string, string> {
  const found = new Map<string, string>();
  for (const file of sourceFiles(SRC)) {
    const text = readFileSync(file, 'utf8');
    for (const q of text.matchAll(/useQuery\(\{([\s\S]{0,1200}?)\}\);/g)) {
      for (const m of q[1].matchAll(/\.rpc\(\s*['"]([a-z][a-z0-9_]*)['"]/g)) found.set(m[1], relative(SRC, file));
    }
  }
  return found;
}

const demoRpcs = new Set(Object.keys(DEMO_RPCS));
const demoFunctions = new Set(Object.keys(DEMO_FUNCTIONS));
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

  it('no screen a visitor can open reads something listed as not for visitors', () => {
    const broken = [...readOnOpen()].filter(
      ([name]) => notInDemo.rpcs.not_for_visitors.includes(name) && !(name in READ_ON_OPEN_OUTSIDE_DEMO),
    );
    expect(broken.map(([name, file]) => `${name} (${file})`)).toEqual([]);
  });

  it('the check finds the Extra features mistake', () => {
    const sample = "useQuery({ queryFn: async () => { const { data } = await supabase.rpc('studio_feature_states', {}); return data; } });";
    expect([...sample.matchAll(/useQuery\(\{([\s\S]{0,1200}?)\}\);/g)].length).toBe(1);
  });

  it('not-in-demo.json lists only things the app still calls and the demo still lacks', () => {
    const stale = [
      ...[...listed.rpcs].filter((n) => demoRpcs.has(n) || !called.rpcs.has(n)),
      ...[...listed.functions].filter((n) => demoFunctions.has(n) || !called.functions.has(n)),
    ];
    expect(stale).toEqual([]);
  });
});
