// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

// Prevention for the client import bug of 24 Dec 2026: a studio's internet filter answered the
// client save with its own page, while the duplicate check with the same rows got through. The
// save also carried the file name, tab name and column headings. Any call that saves a sheet's
// rows sends only the rows (and an opaque fingerprint); the name and headings go in a separate
// call whose loss costs nothing. This checks every such call in the app, present and future.

const SRC = join(__dirname, '..');
const ROW_KEYS = /\bp_(rows|clients|students|shoots|people|lines)\s*:/;
const SHEET_KEYS = ['p_file_name', 'p_sheet_name', 'p_mapping', 'p_headers', 'p_tab_name'];
const EMPTY = /^(''|""|\{\}|\{\} as Json|null|undefined)$/;

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) return f === '__tests__' || f === 'node_modules' ? [] : files(p);
    return /\.(ts|tsx)$/.test(f) && !/\.test\.tsx?$/.test(f) ? [p] : [];
  });
}

/** Each `.rpc('name', { ... })` call with its argument object's text. */
function rpcCalls(src: string): Array<{ fn: string; body: string }> {
  const out: Array<{ fn: string; body: string }> = [];
  const re = /\.rpc\(\s*'([a-z_]+)'\s*,\s*\{/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(src))) {
    let depth = 1;
    let i = re.lastIndex;
    while (i < src.length && depth > 0) {
      if (src[i] === '{') depth += 1;
      else if (src[i] === '}') depth -= 1;
      i += 1;
    }
    out.push({ fn: m[1], body: src.slice(re.lastIndex, i - 1) });
  }
  return out;
}

describe('import saves carry only the rows', () => {
  it('no call that saves sheet rows also sends the file name, tab name or headings', () => {
    const found: string[] = [];
    let saves = 0;
    for (const f of files(SRC)) {
      for (const call of rpcCalls(readFileSync(f, 'utf8'))) {
        if (!ROW_KEYS.test(call.body)) continue;
        saves += 1;
        for (const key of SHEET_KEYS) {
          const v = new RegExp(`\\b${key}\\s*:\\s*([^,\\n]+)`).exec(call.body)?.[1]?.trim().replace(/,$/, '');
          if (v !== undefined && !EMPTY.test(v)) found.push(`${relative(SRC, f)}: ${call.fn} sends ${key}: ${v}`);
        }
      }
    }
    expect(saves).toBeGreaterThanOrEqual(2); // the client and money imports at least: the scan still sees them
    expect(found, 'Send the name and headings in their own call after the save (see name_client_import_batch)').toEqual([]);
  });
});
