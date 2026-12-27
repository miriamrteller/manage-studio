#!/usr/bin/env node
/**
 * Remove packages/shared's previous build before `pnpm email:bundle`.
 *
 * packages/shared is a composite (incremental) tsc project. Built on top of
 * an old dist + tsconfig.tsbuildinfo, tsc can write .d.ts files that differ
 * from a fresh build (for example z.enum members in another order), so the
 * committed email-dist did not match CI's fresh build and the local-stack job
 * failed. A clean build each time gives the same files as CI.
 */
import { rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const shared = join(dirname(fileURLToPath(import.meta.url)), '..', 'packages/shared');
for (const p of ['dist', 'tsconfig.tsbuildinfo']) rmSync(join(shared, p), { recursive: true, force: true });
