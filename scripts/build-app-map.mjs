#!/usr/bin/env node
/**
 * Build the "app map" Ask OpalSwift searches (supabase/functions/_shared/app-map.ts):
 * for every studio admin page, the words on it (headings, buttons, field names,
 * hints) in English and Hebrew, in each guided kind of business's own wording.
 *
 * It reads only the app's own wording: the admin routes in apps/web/src/router.tsx,
 * the Settings tabs, the translation keys each page's code uses, and
 * apps/web/src/i18n (with the vertical overlays). No code, secrets or studio data
 * go into it.
 *
 * Run after changing an admin page or its wording: `node scripts/build-app-map.mjs`.
 * apps/web/src/__tests__/assistant-app-map.test.ts fails if it is stale.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const src = join(root, 'apps/web/src');

/** The kinds of business Ask OpalSwift has guides for, and their wording overlay. */
const SKIN_OVERLAYS = { photographer: 'photographer', 'dance-studio': 'dance' };
/** A file reached from more pages than this is shared (layout, buttons): its words belong to no page. */
const SHARED_FILE_PAGES = 3;
/** How many imports deep a page's own components are followed. */
const IMPORT_DEPTH = 3;
/** Wording used on more pages than this is left out (Save, Cancel, Loading). */
const COMMON_KEY_PAGES = 6;
/** Pages left out: the Help page is the guides themselves. */
const LEFT_OUT = new Set(['/admin/help']);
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
function importsOf(file) {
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

/** The page's own files: the start files and what they import, a few levels deep. */
function filesFrom(startFiles) {
  const seen = new Set(startFiles);
  let frontier = [...startFiles];
  for (let depth = 0; depth < IMPORT_DEPTH; depth++) {
    const next = [];
    for (const file of frontier) {
      for (const { file: target } of importsOf(file)) {
        if (seen.has(target) || isSkipped(target)) continue;
        seen.add(target);
        next.push(target);
      }
    }
    frontier = next;
  }
  return seen;
}

/** Admin pages: path → the files that make the page (detail pages fold into their list page). */
function adminPages() {
  const routerFile = join(src, 'router.tsx');
  const router = read(routerFile);
  const lazyFiles = new Map();
  for (const m of router.matchAll(/const (\w+) = lazy\(\(\) => import\("([^"]+)"\)(?:\.then\(\(m\) => \(\{ default: m\.(\w+) \}\)\))?\);/g)) {
    const file = resolveImport(routerFile, m[2]);
    if (file) lazyFiles.set(m[1], file);
  }
  const pages = new Map();
  for (const m of router.matchAll(/\{ path: "(admin[^"]*)", element: <AdminRoute><(\w+) \/><\/AdminRoute> \}/g)) {
    const [, routePath, component] = m;
    if (routePath.startsWith('admin/dev/')) continue;
    const file = lazyFiles.get(component);
    if (!file) continue;
    // admin/people/:personId → /admin/people (a person's page opens from the list).
    const path = `/${routePath.split('/:')[0]}`;
    if (LEFT_OUT.has(path)) continue;
    const files = pages.get(path) ?? [];
    files.push(file);
    pages.set(path, files);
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
      pages.set(path, [imported.get(component)]);
      return;
    }
    // A tab made in the page itself: the forms its function uses.
    const body = settings.match(new RegExp(`function ${component}\\([\\s\\S]*?\\n}`))?.[0] ?? '';
    const used = [...imported.entries()].filter(([name]) => new RegExp(`<${name}\\b`).test(body)).map(([, file]) => file);
    pages.set(path, used);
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
  return plain.length > MAX_STRING_CHARS ? `${plain.slice(0, MAX_STRING_CHARS - 1)}…` : plain;
}

export function buildAppMapSource() {
  const pages = adminPages();
  const pageFiles = new Map([...pages].map(([path, files]) => [path, filesFrom(files)]));

  // Files several pages share (a dialog used everywhere) say nothing about one page.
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

  const keysByPage = new Map();
  for (const [path, files] of pageFiles) {
    const startFiles = new Set(pages.get(path));
    const keys = [];
    for (const file of [...files].sort()) {
      if (!startFiles.has(file) && (reach.get(file) ?? 0) > SHARED_FILE_PAGES) continue;
      for (const m of read(file).matchAll(/['"`]([a-z][A-Za-z0-9_]*(?:\.[A-Za-z0-9_]+)+)['"`]/g)) {
        if (base.en.has(m[1]) && !keys.includes(m[1])) keys.push(m[1]);
      }
    }
    keysByPage.set(path, keys);
  }

  // Words on many pages ("Save", "Cancel", "Loading...") say nothing about where a thing is.
  const keyPages = new Map();
  for (const keys of keysByPage.values()) for (const key of keys) keyPages.set(key, (keyPages.get(key) ?? 0) + 1);
  for (const [path, keys] of keysByPage) keysByPage.set(path, keys.filter((key) => keyPages.get(key) <= COMMON_KEY_PAGES));

  const map = {};
  for (const skin of Object.keys(SKIN_OVERLAYS)) {
    map[skin] = {};
    for (const [path, keys] of [...keysByPage].sort(([a], [b]) => a.localeCompare(b))) {
      const words = {};
      for (const lang of ['en', 'he']) {
        const list = [];
        for (const key of keys) {
          const text = overlays[skin][lang].get(key) ?? base[lang].get(key);
          const value = text ? clean(text) : '';
          if (value.length > 1 && !list.includes(value)) list.push(value);
        }
        words[lang] = list;
      }
      map[skin][path] = words;
    }
    // The same words from different keys ("Cancel") count as common too.
    for (const lang of ['en', 'he']) {
      const pagesWith = new Map();
      for (const words of Object.values(map[skin])) for (const text of words[lang]) pagesWith.set(text, (pagesWith.get(text) ?? 0) + 1);
      for (const words of Object.values(map[skin])) words[lang] = words[lang].filter((text) => pagesWith.get(text) <= COMMON_KEY_PAGES);
    }
    for (const [path, words] of Object.entries(map[skin])) if (words.en.length === 0) delete map[skin][path];
  }

  return `/** Generated by scripts/build-app-map.mjs from apps/web/src (admin pages and their wording) — do not edit. */
export type AppPageWords = { en: string[]; he: string[] };
/** For each guided kind of business (tenants.skin): admin page address → the words on that page. */
export const APP_MAP: Record<string, Record<string, AppPageWords>> = ${JSON.stringify(map, null, 1)};
`;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const out = join(root, 'supabase/functions/_shared/app-map.ts');
  writeFileSync(out, buildAppMapSource());
  console.log(`Wrote ${out}`);
}
