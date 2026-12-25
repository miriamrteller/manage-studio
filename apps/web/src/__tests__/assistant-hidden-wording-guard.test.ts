/**
 * Prevention for Ask OpalSwift describing hidden features (PR #990, 25 Dec 2026).
 *
 * Why it wasn't caught: the wording Ask OpalSwift knows (scripts/build-app-map.mjs) was
 * taken from every page's files, whether or not a switch hid that part of the page. Gates
 * were a hand list, and nothing checked the list against the code that hides things.
 *
 * This test reads the code itself. For every `{SWITCH && …}` (and `SWITCH ? … : …`) on a
 * hiding switch below, it collects the wording used inside it, including the wording of
 * components rendered there. Wording used only behind a switch must carry that switch's
 * gate in the app map, so Ask OpalSwift leaves it out until the switch is on.
 * A new hiding switch goes in SWITCHES, with its gate in GATED_WORDING and gatesFor.
 * Run: pnpm -C apps/web test assistant-hidden-wording-guard
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
// @ts-expect-error plain JS build script
import { gateOf } from '../../../../scripts/build-app-map.mjs';

const SRC = resolve(__dirname, '..');
const SKIPPED_DIRS = new Set(['node_modules', '__tests__', 'test', 'demo', 'i18n']);

/** Switches that hide a feature from studios, and the app-map gate that hides its wording. */
const SWITCHES: Record<string, string> = {
  SETUP_FOR_SALE: 'setup_for_sale',
  CARD_ONBOARDING_LIVE: 'card_onboarding',
  cardOnboardingShown: 'card_onboarding',
  showCardStep: 'card_onboarding',
  PLATFORM_PRICES_LIVE: 'platform_plan',
  showsPlatformPlan: 'platform_plan',
  platformPlanOpen: 'platform_plan',
};

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return SKIPPED_DIRS.has(name) ? [] : sourceFiles(full);
    if (!/\.(ts|tsx)$/.test(name) || /\.test\.(ts|tsx)$/.test(name) || name.endsWith('.d.ts')) return [];
    return [full];
  });
}

const stripComments = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
const code = new Map(sourceFiles(SRC).map((f) => [f, stripComments(readFileSync(f, 'utf8'))]));
const KEY = /\bt\(\s*['"`]([a-z0-9_]+(?:\.[a-z0-9_]+)+)['"`]/g;
const keysIn = (s: string) => [...s.matchAll(KEY)].map((m) => m[1]);

/** The text from `start` to the brace that closes the `{` just before it. */
function spanFrom(s: string, start: number): string {
  let depth = 1;
  for (let i = start; i < s.length; i++) {
    if (s[i] === '{') depth++;
    else if (s[i] === '}' && --depth === 0) return s.slice(start, i);
  }
  return s.slice(start);
}

function resolveImport(file: string, name: string): string | undefined {
  const src = code.get(file)!;
  const m = new RegExp(`import\\s*\\{[^}]*\\b${name}\\b[^}]*\\}\\s*from\\s*['"]([^'"]+)['"]`).exec(src)
    ?? new RegExp(`import\\s+${name}\\s+from\\s*['"]([^'"]+)['"]`).exec(src);
  if (!m) return undefined;
  const spec = m[1];
  const base = spec.startsWith('@/') ? join(SRC, spec.slice(2)) : spec.startsWith('.') ? resolve(dirname(file), spec) : undefined;
  if (!base) return undefined;
  return [`${base}.tsx`, `${base}.ts`, join(base, 'index.tsx'), join(base, 'index.ts')].find((p) => existsSync(p) && code.has(p));
}

const spanStarts = (src: string, name: string) =>
  [...src.matchAll(new RegExp(`\\{\\s*\\(?\\s*${name}\\b[^&?}!]*(?:&&|\\?)`, 'g'))].map((m) => m.index! + m[0].length);

/** Wording behind each switch (key -> gate), and the component files rendered only there. */
function hiddenWording() {
  const keys = new Map<string, { gate: string; where: string }>();
  const components = new Set<string>();
  for (const [file, src] of code) {
    for (const [name, gate] of Object.entries(SWITCHES)) {
      for (const at of spanStarts(src, name)) {
        const span = spanFrom(src, at);
        const where = relative(SRC, file);
        const found = keysIn(span);
        for (const comp of new Set([...span.matchAll(/<([A-Z]\w*)/g)].map((c) => c[1]))) {
          const target = resolveImport(file, comp);
          if (target) {
            components.add(target);
            found.push(...keysIn(code.get(target)!));
          }
        }
        for (const key of found) if (!keys.has(key)) keys.set(key, { gate, where });
      }
    }
  }
  return { keys, components };
}

/** Wording shown outside every switch: all files but the hidden-only components, spans removed. */
function openWording(components: Set<string>): Set<string> {
  const out = new Set<string>();
  for (const [file, src] of code) {
    if (components.has(file)) continue;
    let open = src;
    for (const name of Object.keys(SWITCHES)) for (const at of spanStarts(src, name)) open = open.replace(spanFrom(src, at), '');
    keysIn(open).forEach((k) => out.add(k));
  }
  return out;
}

describe('Ask OpalSwift leaves out wording that a switch hides', () => {
  const { keys: hidden, components } = hiddenWording();
  const shownOpenly = openWording(components);

  it('finds the hidden parts', () => {
    expect(hidden.size).toBeGreaterThan(5);
  });

  it('gates every key used only behind a switch', () => {
    const missing = [...hidden]
      .filter(([key, { gate }]) => !shownOpenly.has(key) && gateOf(key) !== gate)
      .map(([key, { gate, where }]) => `${key} (behind ${gate} in ${where}, app map gate: ${gateOf(key) ?? 'none'})`);
    expect(missing).toEqual([]);
  });
});
