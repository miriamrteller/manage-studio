/**
 * Guard (bug self-serve-signup-hq-lead, 28 Dec 2026): a live Edge Function must wire every optional
 * dependency it is meant to have.
 *
 * Shared Edge Function code takes its outside calls as a `…Deps` object, so tests can pass fakes.
 * When a member is optional, the shared code skips that step if it is missing (`if (deps.x)`,
 * `deps.x?.()`). The live factory in provision-studio never passed `addTrialLead`, so every
 * self-serve sign-up skipped HQ Leads with no error. The unit tests passed their own fake,
 * which is why none of them caught it.
 *
 * Rule: in every live factory (`function name(…): SomethingDeps {`), every optional member of that
 * interface must be supplied. The only exception is a member whose own doc comment says it is for
 * tests ("Tests only", "For tests", "tests set it").
 */
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = path.resolve(__dirname, '../../../../supabase/functions');

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) return e.name === 'email-dist' || e.name === 'node_modules' ? [] : sourceFiles(p);
    return p.endsWith('.ts') && !p.endsWith('.test.ts') ? [p] : [];
  });
}

/** The text between the brace at `open` and its matching close. */
function block(src: string, open: number): string {
  let depth = 0;
  for (let i = open; i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}' && --depth === 0) return src.slice(open + 1, i);
  }
  throw new Error('unbalanced braces');
}

interface Member { name: string; testsOnly: boolean }

/** Optional top-level members of an interface body, with whether their doc comment marks them as for tests. */
function optionalMembers(body: string): Member[] {
  const out: Member[] = [];
  const re = /(\/\*\*(?:[^*]|\*(?!\/))*\*\/\s*)?^ {2}(?:readonly\s+)?(\w+)\?\s*[:(]/gm;
  for (const m of body.matchAll(re)) out.push({ name: m[2], testsOnly: /\btests?\b/i.test(m[1] ?? '') });
  return out;
}

const files = sourceFiles(ROOT).map((f) => ({ f: path.relative(ROOT, f), src: readFileSync(f, 'utf8') }));

const interfaces = new Map<string, Member[]>();
for (const { src } of files) {
  for (const m of src.matchAll(/export interface (\w*Deps)\s*\{/g)) {
    interfaces.set(m[1], optionalMembers(block(src, m.index! + m[0].length - 1)));
  }
}

const factories = files.flatMap(({ f, src }) =>
  [...src.matchAll(/function (\w+)\([^)]*\):\s*(\w*Deps)(?:\s*\|\s*null)?\s*\{/g)].map((m) => ({
    where: `${f} ${m[1]}()`,
    type: m[2],
    body: block(src, m.index! + m[0].length - 1),
  })),
);

describe('live deps wiring guard', () => {
  it('finds the live factories it is meant to check', () => {
    const names = factories.map((x) => x.where);
    for (const known of ['selfServeDeps()', 'serviceDeps()', 'setupOfferDeps()']) {
      expect(names.some((n) => n.endsWith(known)), known).toBe(true);
    }
  });

  it('every live factory supplies each optional dependency that is not for tests', () => {
    const missing: string[] = [];
    for (const { where, type, body } of factories) {
      for (const { name, testsOnly } of interfaces.get(type) ?? []) {
        if (testsOnly) continue;
        const supplied = new RegExp(`(^|[\\s,{])(async\\s+)?${name}\\s*[:(,}]`, 'm').test(body);
        if (!supplied) missing.push(`${where}: ${type}.${name}`);
      }
    }
    expect(missing, 'Pass these in the live factory, or mark the member "Tests only" in its doc comment').toEqual([]);
  });
});
