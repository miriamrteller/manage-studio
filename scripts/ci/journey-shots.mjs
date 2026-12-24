#!/usr/bin/env node
/**
 * Prints the client journey walk's stopping-screen pictures (dev only, JPEG) as
 * GitHub annotations, base64-encoded, so they can be read through the checks API
 * without downloading the run's files. GitHub keeps at most 10 notices per step,
 * so each step prints one slice:
 *
 *   node scripts/ci/journey-shots.mjs <shots dir> <part> <parts>
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const [dir, partArg = '1', partsArg = '1'] = process.argv.slice(2);
if (!dir || !existsSync(dir)) process.exit(0);
const files = readdirSync(dir).filter((f) => f.endsWith('.jpg')).sort();
const part = Number(partArg);
const per = Math.ceil(files.length / Number(partsArg));
for (const f of files.slice((part - 1) * per, part * per).slice(0, 10)) {
  const path = join(dir, f);
  if (statSync(path).size > 45_000) { console.log(`::notice title=shot ${f}::too big to print`); continue; }
  console.log(`::notice title=shot ${f}::${readFileSync(path).toString('base64')}`);
}
