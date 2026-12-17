// Every supabase/setup-cli step in .github/workflows must pin one exact CLI
// version, and all of them the same one. "latest" asks GitHub's API which
// release is newest, and that call is rate-limited: the nightly prod backup
// failed on it twice (Dec 13 and Dec 15, 2026) before it was pinned.
import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const EXACT = /^\d+\.\d+\.\d+$/;

/** Returns [{ line, version }] for each setup-cli step in one workflow's text. */
export function setupCliPins(text) {
  const lines = text.split('\n');
  const pins = [];
  for (let i = 0; i < lines.length; i++) {
    if (!/uses:\s*supabase\/setup-cli@/.test(lines[i])) continue;
    const indent = lines[i].search(/\S/);
    let version = null;
    for (let j = i + 1; j < lines.length; j++) {
      const l = lines[j];
      if (l.trim() === '') continue;
      const ind = l.search(/\S/);
      if (ind < indent || (ind === indent && l.trimStart().startsWith('- '))) break;
      const m = l.match(/^\s*version:\s*["']?([^"'\s#]+)/);
      if (m) { version = m[1]; break; }
    }
    pins.push({ line: i + 1, version });
  }
  return pins;
}

/** Checks a map of { file: text }. Returns a list of error strings. */
export function checkPins(files) {
  const errors = [];
  const seen = new Map();
  for (const [file, text] of Object.entries(files)) {
    for (const { line, version } of setupCliPins(text)) {
      if (!version) errors.push(`${file}:${line} setup-cli has no version: pin one exact version`);
      else if (!EXACT.test(version)) errors.push(`${file}:${line} setup-cli version "${version}" is not an exact version`);
      else seen.set(`${file}:${line}`, version);
    }
  }
  const versions = new Set(seen.values());
  if (versions.size > 1) {
    errors.push(`setup-cli versions differ: ${[...seen].map(([w, v]) => `${w}=${v}`).join(', ')}`);
  }
  return errors;
}

export function loadWorkflows(root) {
  const dir = join(root, '.github', 'workflows');
  const out = {};
  for (const f of readdirSync(dir)) {
    if (f.endsWith('.yml') || f.endsWith('.yaml')) out[join('.github/workflows', f)] = readFileSync(join(dir, f), 'utf8');
  }
  return out;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
  const errors = checkPins(loadWorkflows(root));
  for (const e of errors) console.error(e);
  process.exit(errors.length ? 1 : 0);
}
