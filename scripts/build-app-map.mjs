#!/usr/bin/env node
/**
 * Build the "app map" Ask OpalSwift searches (supabase/functions/_shared/app-map.ts),
 * straight from the app's code, so the code is the source of truth for "how do I…"
 * and "where is…". For every page in the router (the studio's admin pages and
 * Settings tabs, the teachers' page, and the pages clients see), it lists the parts
 * the page is made of (the page itself, its dialogs, forms and panels, followed
 * through the imports) and the words each part shows (headings, buttons, field
 * names, hints, messages), in English and Hebrew, with each guided kind of
 * business's own wording.
 *
 * It reads only the app's own code and wording: apps/web/src/router.tsx, the
 * Settings tabs, the translation keys each file uses, and apps/web/src/i18n (with
 * the vertical overlays). No secrets or studio data go into it.
 *
 * CI keeps it current: apps/web/src/__tests__/assistant-app-map.test.ts fails when it
 * is stale, or when a page or a file with wording is missing from it. To refresh it:
 * `node scripts/build-app-map.mjs`.
 */
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
export const src = join(root, 'apps/web/src');

/** The kinds of business Ask OpalSwift answers for, and their wording overlay. */
const SKIN_OVERLAYS = { photographer: 'photographer', 'dance-studio': 'dance' };
/** A part reached from more pages than this is shared (a dialog used in many places). */
const SHARED_FILE_PAGES = 3;
/** How many imports deep a page's parts are followed: deep enough for a dialog inside a tab inside a page. */
const IMPORT_DEPTH = 8;
/** Short wording (a few words) used on more pages than this is left out: Save, Cancel, Loading. */
const COMMON_TEXT_PAGES = 6;
const COMMON_TEXT_WORDS = 3;
/** Pages left out: the Help page is the guides themselves; a student sees the portal page; legal texts and sign-in plumbing say nothing about how to do things; an idea's plan page is only reached from its email. */
const LEFT_OUT = new Set(['/admin/help', '/admin/ideas', '/dashboard', '/dashboard/student', '/legal', '/unsubscribe']);
const LEFT_OUT_PREFIXES = ['/admin/dev', '/dashboard/admin', '/platform', '/auth', '/embed', '/legal-pack'];
/**
 * Wording of features that stay hidden until switched on (card set-up while CARD_ONBOARDING_LIVE
 * is false, the OpalSwift plan, its payment banner, trial banner and trial end while PLATFORM_PRICES_LIVE is false,
 * set-up for sale on the plan page while SETUP_FOR_SALE is false). First match wins, so narrow prefixes go first.
 * assistant-hidden-wording-guard.test.ts checks this list against the code that hides things.
 * Their parts are tagged with the switch, and Ask OpalSwift leaves them out until it is on
 * (_shared/app-pages.ts), so it never tells a studio about something it can't see yet.
 */
export const GATED_WORDING = [
  ['card_payments.', 'card_onboarding'],
  ['settings.platform_plan.help_', 'setup_for_sale'],
  ['settings.platform_plan.setup_option', 'setup_for_sale'],
  ['settings.platform_plan.setup_offer_', 'setup_for_sale'],
  ['settings.platform_plan.add_setup', 'setup_for_sale'],
  ['settings.platform_plan.', 'platform_plan'],
  ['trial_banner.', 'platform_plan'],
  ['trial_ended.', 'platform_plan'],
  ['plan_banner.', 'platform_plan'],
];
export const gateOf = (key) => GATED_WORDING.find(([prefix]) => key.startsWith(prefix))?.[1];

/*
 * New features on the release list (packages/shared/src/releases.ts) show only once released
 * for the studio (`useIsReleased()('<id>')`); studios on monthly updates get them on the 1st.
 * Their wording is found from the code that hides them and tagged `release:<id>`, and Ask
 * OpalSwift leaves it out until that studio has the feature (_shared/app-pages.ts gatesFor).
 * The release list is the one source: a new release is covered without being added here.
 */
const releaseIds = () => new Set([...read(join(root, 'packages/shared/src/releases.ts')).matchAll(/\bid:\s*'([a-z0-9_]+)'/g)].map((m) => m[1]));

function sourceFilesUnder(dir) {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return ['node_modules', '__tests__', 'test', 'demo', 'i18n'].includes(name) ? [] : sourceFilesUnder(full);
    return /\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name) && !name.endsWith('.d.ts') ? [full] : [];
  });
}

export const stripComments = (text) => text.replace(/\/\*[\s\S]*?\*\//g, (c) => ' '.repeat(c.length)).replace(/(^|[^:])\/\/.*$/gm, (c) => ' '.repeat(c.length));

/** Index just past a string or template literal starting at i. */
function skipString(text, i) {
  const quote = text[i];
  for (let j = i + 1; j < text.length; j++) {
    if (text[j] === '\\') j++;
    else if (text[j] === quote) return j + 1;
  }
  return text.length;
}

/** End of an expression starting at i: the first of `stops` at depth 0 (or where an outer bracket closes). */
function expressionEnd(text, i, stops) {
  let depth = 0;
  for (let j = i; j < text.length; j++) {
    const c = text[j];
    if (c === '"' || c === "'" || c === '`') { j = skipString(text, j) - 1; continue; }
    if ('({['.includes(c)) depth++;
    else if (')}]'.includes(c)) { if (depth === 0) return j; depth--; }
    else if (depth === 0 && stops.includes(c)) return j;
  }
  return text.length;
}

/** Release id each name in a file stands for: `const x = useIsReleased()('id')`, a hook that returns one, or `fn('id')`. */
function releaseNames(text, ids, constants, hooks) {
  const arg = (a) => (a.startsWith("'") || a.startsWith('"') ? a.slice(1, -1) : constants.get(a));
  const vars = new Map();
  for (const m of text.matchAll(/const\s+(\w+)\s*=\s*useIsReleased\(\)\(\s*('[a-z0-9_]+'|"[a-z0-9_]+"|[A-Z][A-Z0-9_]*)\s*\)/g)) {
    const id = arg(m[2]);
    if (id && ids.has(id)) vars.set(m[1], id);
  }
  for (const [hook, id] of hooks) for (const m of text.matchAll(new RegExp(`const\\s+(\\w+)\\s*=\\s*${hook}\\(\\)`, 'g'))) vars.set(m[1], id);
  const fns = [...text.matchAll(/const\s+(\w+)\s*=\s*useIsReleased\(\)\s*;/g)].map((m) => m[1]);
  return { vars, fns, arg };
}

/** Spans of a file shown only once a release is on: [start, end, id]. Whole file when it returns early without it. */
function releaseSpans(text, ids, constants, hooks) {
  const { vars, fns, arg } = releaseNames(text, ids, constants, hooks);
  const spans = [];
  const conditions = [...vars].map(([name, id]) => ({ pattern: `\\b${name}\\b`, id }));
  for (const fn of fns) {
    for (const m of text.matchAll(new RegExp(`\\b${fn}\\(\\s*('[a-z0-9_]+'|"[a-z0-9_]+"|[A-Z][A-Z0-9_]*)\\s*\\)`, 'g'))) {
      const id = arg(m[1]);
      if (id && ids.has(id)) conditions.push({ pattern: m[0].replace(/[()]/g, '\\$&'), id });
    }
  }
  for (const { pattern, id } of conditions) {
    if (new RegExp(`if\\s*\\(\\s*!${pattern}\\s*\\)\\s*return\\b`).test(text)) spans.push([0, text.length, id]);
    for (const m of text.matchAll(new RegExp(`(!\\s*)?${pattern}\\s*(&&|\\?)(?!\\?)`, 'g'))) {
      const at = m.index + m[0].length;
      if (m[2] === '&&') {
        if (!m[1]) spans.push([at, expressionEnd(text, at, ';,'), id]);
      } else {
        const colon = expressionEnd(text, at, ':');
        if (!m[1]) spans.push([at, colon, id]);
        else spans.push([colon + 1, expressionEnd(text, colon + 1, ';,'), id]);
      }
    }
  }
  return spans;
}

/** Wording key → release id, for wording shown only once that release is on. */
export function releaseGatedKeys(known) {
  const ids = releaseIds();
  const files = sourceFilesUnder(src).map((file) => ({ file, text: stripComments(read(file)) }));
  const constants = new Map();
  for (const { text } of files) for (const m of text.matchAll(/const\s+([A-Z][A-Z0-9_]*)\s*=\s*'([a-z0-9_]+)'/g)) if (ids.has(m[2])) constants.set(m[1], m[2]);
  const hooks = new Map();
  for (const { text } of files) {
    for (const m of text.matchAll(/function\s+(use\w+)\s*\([^)]*\)[^{]*\{\s*return\s+useIsReleased\(\)\(\s*('[a-z0-9_]+'|[A-Z][A-Z0-9_]*)\s*\)/g)) {
      const id = m[2].startsWith("'") ? m[2].slice(1, -1) : constants.get(m[2]);
      if (id && ids.has(id)) hooks.set(m[1], id);
    }
  }
  const keyRe = /['"`]([a-z][A-Za-z0-9_]*(?:\.[A-Za-z0-9_]+)+)['"`]/g;
  const keysIn = (text) => [...text.matchAll(keyRe)].map((m) => m[1]).filter((k) => known.has(k));
  const gated = new Map();
  const open = new Set();
  const hiddenComponents = new Map();
  for (const { file, text } of files) {
    const spans = releaseSpans(text, ids, constants, hooks);
    let rest = text;
    for (const [start, end, id] of spans) {
      const span = text.slice(start, end);
      for (const key of keysIn(span)) if (!gated.has(key)) gated.set(key, id);
      rest = rest.slice(0, start) + ' '.repeat(end - start) + rest.slice(end);
      for (const comp of new Set([...span.matchAll(/<([A-Z]\w*)/g)].map((c) => c[1]))) {
        const target = importsOf(file).find((i) => i.names.includes(comp))?.file;
        if (target) hiddenComponents.set(target, [...(hiddenComponents.get(target) ?? []), { from: file, comp, id }]);
      }
    }
    files.find((f) => f.file === file).rest = rest;
  }
  // A component counts as hidden only when every file that shows it does so behind a release.
  const hiddenOnly = new Map();
  for (const [target, uses] of hiddenComponents) {
    const shownOpenly = files.some((f) => f.file !== target && new RegExp(`<${uses[0].comp}\\b`).test(f.rest ?? ''));
    if (!shownOpenly) hiddenOnly.set(target, uses[0].id);
  }
  for (const [target, id] of hiddenOnly) for (const key of keysIn(read(target))) if (!gated.has(key)) gated.set(key, id);
  for (const f of files) if (!hiddenOnly.has(f.file)) keysIn(f.rest ?? f.text).forEach((k) => open.add(k));
  for (const key of [...gated.keys()]) if (open.has(key)) gated.delete(key);
  return gated;
}
/** Characters per string kept; long hints are cut. */
const MAX_STRING_CHARS = 160;
/** Folders whose files are never a page's own (shared building blocks). */
const SKIP_DIRS = ['components/ui/', 'components/Navigation/', 'layouts/', 'i18n/', 'lib/', 'hooks/', 'contexts/', 'services/', 'types/'];

const read = (file) => readFileSync(file, 'utf8');

function resolveImport(fromFile, spec) {
  let base;
  if (spec.startsWith('@/')) base = join(src, spec.slice(2));
  else if (spec.startsWith('.')) base = join(dirname(fromFile), spec);
  else return null;
  for (const ext of ['', '.tsx', '.ts', '/index.tsx', '/index.ts']) {
    const file = base + ext;
    if (existsSync(file) && /\.(tsx|ts)$/.test(file)) return file;
  }
  return null;
}

/** For an index file that only re-exports: the file each imported name comes from. */
function barrelTargets(file, names) {
  if (!/\/index\.tsx?$/.test(file)) return null;
  const text = read(file);
  const from = new Map();
  for (const m of text.matchAll(/export\s+(?:type\s+)?\{([^}]*)\}\s+from\s+['"]([^'"]+)['"]/g)) {
    const target = resolveImport(file, m[2]);
    for (const part of m[1].split(',')) {
      const [orig, alias] = part.trim().replace(/^type\s+/, '').split(/\s+as\s+/);
      if (orig) from.set((alias ?? orig).trim(), target);
    }
  }
  if (from.size === 0) return null;
  return names.map((name) => from.get(name) ?? null);
}

/** Imported names → files, for one source file. */
export function importsOf(file) {
  const text = read(file);
  const out = [];
  for (const m of text.matchAll(/import\s+(?:type\s+)?([\s\S]*?)\s+from\s+['"]([^'"]+)['"]/g)) {
    if (/^type\s/.test(m[0].slice(7))) continue;
    const target = resolveImport(file, m[2]);
    if (!target) continue;
    const specs = [...m[1].matchAll(/([A-Za-z_$][\w$]*)(?:\s+as\s+([A-Za-z_$][\w$]*))?/g)];
    // Through a folder's index.ts, only to the files of the names actually imported.
    const throughBarrel = barrelTargets(target, specs.map((n) => n[1]));
    if (throughBarrel) {
      for (const [i, file] of throughBarrel.entries()) if (file) out.push({ file, names: [specs[i][2] ?? specs[i][1]] });
      continue;
    }
    out.push({ file: target, names: specs.map((n) => n[2] ?? n[1]) });
  }
  for (const m of text.matchAll(/import\(\s*['"]([^'"]+)['"]\s*\)/g)) {
    const target = resolveImport(file, m[1]);
    if (target) out.push({ file: target, names: [] });
  }
  return out;
}

function isSkipped(file) {
  const rel = relative(src, file).replaceAll('\\', '/');
  return rel.includes('__tests__') || /\.test\.tsx?$/.test(rel) || SKIP_DIRS.some((dir) => rel.startsWith(dir));
}

/** The page's own files, nearest first: the start files and what they import, several levels deep. */
function filesFrom(startFiles) {
  const seen = new Set(startFiles);
  const ordered = [...startFiles];
  let frontier = [...startFiles];
  for (let depth = 0; depth < IMPORT_DEPTH; depth++) {
    const next = [];
    for (const file of frontier) {
      for (const { file: target } of importsOf(file)) {
        if (seen.has(target) || isSkipped(target)) continue;
        seen.add(target);
        ordered.push(target);
        next.push(target);
      }
    }
    frontier = next;
  }
  return ordered;
}

/** Lazy page components in the router: component name → file. */
export function routerComponents(routerFile, router) {
  const lazyFiles = new Map();
  for (const m of router.matchAll(/const (\w+) = lazy\(\(\) => import\("([^"]+)"\)(?:\.then\(\(m\) => \(\{ default: m\.(\w+) \}\)\))?\);/g)) {
    const file = resolveImport(routerFile, m[2]);
    if (file) lazyFiles.set(m[1], file);
  }
  return lazyFiles;
}

/** /enrol/pay/:engagementId → /enrol/pay: one entry for a page whatever record it shows. */
const withoutParams = (path) => path.split('/:')[0].replace(/\/\*$/, '') || '/';

/**
 * Every page in the router, by who uses it: the studio's admin pages, the teachers' page,
 * and the pages the studio's clients see (booking, enrolling, paying, their own page).
 * Platform pages, old addresses that forward, sign-in plumbing and dev pages are left out.
 * Detail pages fold into their list page (admin/people/:personId → /admin/people).
 */
function routerPages() {
  const routerFile = join(src, 'router.tsx');
  const router = read(routerFile);
  const lazyFiles = routerComponents(routerFile, router);
  const pages = new Map();
  const add = (kind, path, file) => {
    const entry = pages.get(path) ?? { kind, files: [] };
    if (!entry.files.includes(file)) entry.files.push(file);
    pages.set(path, entry);
  };
  for (const m of router.matchAll(/\{\s*(?:index: true|path: ["']([^"']+)["']),\s*element: ([^\n]*?)\s*\},?\s*$/gm)) {
    const [, routePath = '', element] = m;
    const component = element.match(/<(\w+)\s*\/>/)?.[1];
    const file = component && lazyFiles.get(component);
    if (!file) continue;
    const path = withoutParams(`/${routePath}`.replace(/^\/+/, '/'));
    if (LEFT_OUT.has(path) || LEFT_OUT_PREFIXES.some((prefix) => path.startsWith(prefix))) continue;
    if (element.startsWith('<AdminRoute>')) {
      if (path.startsWith('/admin')) add('admin', path, file);
    } else if (element.startsWith('<TeacherRoute>')) add('teacher', path, file);
    else if (!/^<(SuperAdminRoute|AdminRoute)>/.test(element) && !path.startsWith('/admin')) add('client', path, file);
  }

  // Settings: one page per tab (?tab=…), each its own form.
  const settingsFile = join(src, 'pages/TenantSettingsPage.tsx');
  const settings = read(settingsFile);
  const imported = new Map();
  for (const { file, names } of importsOf(settingsFile)) for (const name of names) imported.set(name, file);
  const tabs = [...settings.matchAll(/id: '([a-z]+)',[\s\S]*?component: (\w+),/g)];
  pages.delete('/admin/settings');
  tabs.forEach(([, id, component], index) => {
    const path = index === 0 ? '/admin/settings' : `/admin/settings?tab=${id}`;
    if (imported.has(component)) {
      pages.set(path, { kind: 'admin', files: [imported.get(component)] });
      return;
    }
    // A tab made in the page itself: the forms its function uses.
    const body = settings.match(new RegExp(`function ${component}\\([\\s\\S]*?\\n}`))?.[0] ?? '';
    const used = [...imported.entries()].filter(([name]) => new RegExp(`<${name}\\b`).test(body)).map(([, file]) => file);
    pages.set(path, { kind: 'admin', files: used });
  });
  return pages;
}

function flatten(obj, prefix = '', out = new Map()) {
  for (const [key, value] of Object.entries(obj)) {
    const full = prefix ? `${prefix}.${key}` : key;
    if (typeof value === 'string') out.set(full, value);
    else if (Array.isArray(value)) out.set(full, value.filter((v) => typeof v === 'string').join(' '));
    else if (value && typeof value === 'object') flatten(value, full, out);
  }
  return out;
}

function clean(text) {
  const plain = text
    .replace(/\{\{[^}]+\}\}/g, '…')
    .replace(/<\/?\d+>/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (plain.length <= MAX_STRING_CHARS) return plain;
  let cut = MAX_STRING_CHARS - 1;
  // %project% stays whole: the assistant puts the studio's own word there (config/studio-words.ts).
  for (const token of plain.matchAll(/%[a-zA-Z_]+(?::[^%]*)?%/g)) {
    if (token.index < cut && token.index + token[0].length > cut) cut = token.index;
  }
  return `${plain.slice(0, cut)}…`;
}

/** RecordAnyPaymentForm.tsx → "Record any payment form"; features/foo/index.tsx → "Foo". */
export function partName(file) {
  const name = basename(file).replace(/\.tsx?$/, '');
  const word = name === 'index' ? basename(dirname(file)) : name;
  const spaced = word
    .replace(/[-_]+/g, ' ')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .trim()
    .toLowerCase();
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

/** Translation keys a file uses, in the order they appear. */
function keysOf(file, known) {
  const keys = [];
  for (const m of read(file).matchAll(/['"`]([a-z][A-Za-z0-9_]*(?:\.[A-Za-z0-9_]+)+)['"`]/g)) {
    if (known.has(m[1]) && !keys.includes(m[1])) keys.push(m[1]);
  }
  return keys;
}

const wordCount = (text) => text.split(' ').filter(Boolean).length;

/** Everything the map is built from, for the build and for the coverage test. */
export function collectAppMap() {
  const pages = routerPages();
  const pageFiles = new Map([...pages].map(([path, { files }]) => [path, filesFrom(files)]));

  // How many pages reach each file: a dialog used on many pages is shared.
  const reach = new Map();
  for (const files of pageFiles.values()) for (const file of files) reach.set(file, (reach.get(file) ?? 0) + 1);

  const base = {
    en: flatten(JSON.parse(read(join(src, 'i18n/en.json')))),
    he: flatten(JSON.parse(read(join(src, 'i18n/he.json')))),
  };
  const overlays = {};
  for (const [skin, name] of Object.entries(SKIN_OVERLAYS)) {
    overlays[skin] = {
      en: flatten(JSON.parse(read(join(src, `i18n/verticals/${name}.en.json`)))),
      he: flatten(JSON.parse(read(join(src, `i18n/verticals/${name}.he.json`)))),
    };
  }

  // Page → parts → keys. A key shows once per page, in the nearest part that uses it.
  const keysOfFile = new Map();
  const pageParts = new Map();
  for (const [path, files] of pageFiles) {
    const startFiles = new Set(pages.get(path).files);
    const used = new Set();
    const parts = [];
    for (const file of files) {
      if (!keysOfFile.has(file)) keysOfFile.set(file, keysOf(file, base.en));
      const keys = keysOfFile.get(file).filter((key) => !used.has(key));
      keys.forEach((key) => used.add(key));
      if (keys.length === 0) continue;
      const shared = !startFiles.has(file) && (reach.get(file) ?? 0) > SHARED_FILE_PAGES;
      parts.push({ file, part: partName(file), shared, keys });
    }
    pageParts.set(path, parts);
  }

  // Short wording on many pages ("Save", "Cancel", "Loading...") says nothing about where a thing is.
  const textPages = new Map();
  for (const parts of pageParts.values()) {
    const texts = new Set(parts.flatMap((p) => p.keys.map((key) => clean(base.en.get(key)))));
    for (const text of texts) textPages.set(text, (textPages.get(text) ?? 0) + 1);
  }
  const isCommon = (text) => wordCount(text) <= COMMON_TEXT_WORDS && (textPages.get(text) ?? 0) > COMMON_TEXT_PAGES;
  // A switch's gate first (it hides the whole feature), then the release the wording waits for.
  const byRelease = releaseGatedKeys(base.en);
  const gateFor = (key) => gateOf(key) ?? (byRelease.has(key) ? `release:${byRelease.get(key)}` : undefined);

  const map = {};
  const wording = {};
  for (const skin of Object.keys(SKIN_OVERLAYS)) wording[skin] = { en: {}, he: {} };
  for (const [path, parts] of [...pageParts].sort(([a], [b]) => a.localeCompare(b))) {
    const seen = { en: new Set(), he: new Set() };
    const out = [];
    // A part's hidden wording goes into its own part, tagged with the switch that shows it.
    const split = parts.flatMap(({ part, shared, keys }) => {
      const gates = [undefined, ...new Set(keys.map(gateFor).filter(Boolean))];
      return gates.map((gate) => ({ part, shared, gate, keys: keys.filter((key) => gateFor(key) === gate) }));
    });
    for (const { part, shared, gate, keys } of split) {
      const words = { en: [], he: [] };
      for (const key of keys) {
        if (isCommon(clean(base.en.get(key)))) continue;
        const values = { en: clean(base.en.get(key) ?? ''), he: clean(base.he.get(key) ?? '') };
        // A repeat only when both languages are: two English wordings can share one Hebrew
        // wording, and a part must never end up with words in one language only.
        if (['en', 'he'].every((lang) => values[lang].length <= 1 || seen[lang].has(values[lang]))) continue;
        for (const lang of ['en', 'he']) {
          const value = values[lang];
          if (value.length <= 1 || words[lang].includes(value)) continue;
          seen[lang].add(value);
          words[lang].push(value);
          // Where a kind of business words it differently, its own wording.
          for (const skin of Object.keys(SKIN_OVERLAYS)) {
            const own = overlays[skin][lang].get(key);
            if (own && clean(own) !== value && !(value in wording[skin][lang])) wording[skin][lang][value] = clean(own);
          }
        }
      }
      if (words.en.length === 0) continue;
      if (words.he.length === 0) throw new Error(`${path}, ${part}: words in English only`);
      out.push({ part, ...(shared ? { shared: true } : {}), ...(gate ? { gate } : {}), en: words.en, he: words.he });
    }
    if (out.length > 0) map[path] = { kind: pages.get(path).kind, parts: out };
  }
  return { map, wording, pageParts, keysOfFile, base, isCommon };
}

export function buildAppMapSource() {
  const { map, wording } = collectAppMap();
  return `/** Generated by scripts/build-app-map.mjs from apps/web/src (every page, its parts and their wording) — do not edit. */
/** card_onboarding / platform_plan / setup_for_sale: wording hidden until that switch is on; release:<id>: until the studio has that release. */
export type WordingGate = "card_onboarding" | "platform_plan" | "setup_for_sale" | \`release:\${string}\`;
export type AppPagePart = { part: string; shared?: true; gate?: WordingGate; en: string[]; he: string[] };
/** admin: a page of the studio's admin; teacher: the teachers' page; client: a page the studio's clients see. */
export type AppPage = { kind: "admin" | "teacher" | "client"; parts: AppPagePart[] };
/** Page address → the parts the page is made of (the page, its dialogs, forms and panels) and the words each shows. */
export const APP_PAGES: Record<string, AppPage> = ${JSON.stringify(map, null, 1)};
/** For each kind of business the assistant answers for (tenants.skin): wording that differs from the base, base → its own. */
export const SKIN_WORDING: Record<string, { en: Record<string, string>; he: Record<string, string> }> = ${JSON.stringify(wording, null, 1)};
`;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const out = join(root, 'supabase/functions/_shared/app-map.ts');
  writeFileSync(out, buildAppMapSource());
  console.log(`Wrote ${out}`);
}
