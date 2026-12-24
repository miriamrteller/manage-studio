// Bug (24 Dec 2026): CI's definer-drift job failed now and then before any step ran, with
// "error from registry: Data limit exceeded" pulling public.ecr.aws/supabase/postgres.
// AWS ECR Public allows unauthenticated users 500 GB of data a month, counted per source IP,
// and not adjustable (docs.aws.amazon.com/AmazonECR/latest/public/public-service-quotas.html).
// GitHub's hosted runners share IPs with everyone else's, so the cap is hit at random.
// Docker Hub is capped per IP too (100 anonymous pulls per 6 hours).
//
// So images that GitHub pulls itself (job `container:` and `services:` images, and
// `docker pull` / `docker run` in steps) come from GitHub's own registry, ghcr.io, where
// Supabase publishes the same images and bandwidth is free. The Supabase CLI
// (`supabase start`) already falls back from public.ecr.aws to ghcr.io and Docker Hub by itself.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const ROOT = new URL('../..', import.meta.url).pathname;
const PER_IP_CAPPED = /\b(public\.ecr\.aws|docker\.io|registry-1\.docker\.io)\//;

function yamlFiles(dir) {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return yamlFiles(full);
    return /\.ya?ml$/.test(name) ? [full] : [];
  });
}

/** Lines that make GitHub (or a step) pull an image: `image:` keys and docker pull/run. */
const PULLS = /^\s*(-\s*)?image:\s*\S|\bdocker\s+(pull|run)\b/;

/** An `image:` with no registry host (e.g. `postgres:17`) comes from Docker Hub. */
const BARE_IMAGE = /^\s*(-\s*)?image:\s*['"]?(?![\w.-]+\.[\w.-]+\/|\$\{\{)[\w./-]+(:[\w.-]+)?['"]?\s*$/;

/** Known Docker Hub pulls, each with why it stays. Add nothing here without a reason. */
const ALLOWED = new Map([
  [
    '        image: postgres:17',
    'sql-tests: the official postgres image is on Docker Hub only (no ghcr.io copy); small, one pull per run',
  ],
]);

export function cappedPulls(text) {
  return text
    .split('\n')
    .map((line, i) => ({ line, n: i + 1 }))
    .filter(({ line }) => !/^\s*#/.test(line) && PULLS.test(line))
    .filter(({ line }) => PER_IP_CAPPED.test(line) || BARE_IMAGE.test(line))
    .filter(({ line }) => !ALLOWED.has(line.replace(/\s+$/, '')));
}

test('no CI job pulls an image from a registry that caps shared runner IPs', () => {
  const offenders = [];
  for (const dir of ['.github/workflows', '.github/actions']) {
    for (const file of yamlFiles(join(ROOT, dir))) {
      for (const { n } of cappedPulls(readFileSync(file, 'utf8'))) offenders.push(`${relative(ROOT, file)}:${n}`);
    }
  }
  assert.deepEqual(offenders, [], 'Pull Supabase images from ghcr.io/supabase/… (see the header of this test)');
});

test('the check catches the pattern that broke', () => {
  assert.equal(cappedPulls('        image: public.ecr.aws/supabase/postgres:17.6.1.143').length, 1);
  assert.equal(cappedPulls('      - run: docker pull public.ecr.aws/supabase/postgres:17').length, 1);
  assert.equal(cappedPulls('        image: supabase/postgres:17.6.1.143').length, 1);
  assert.equal(cappedPulls('        image: ghcr.io/supabase/postgres:17.6.1.143').length, 0);
  assert.equal(cappedPulls('        # image: public.ecr.aws/supabase/postgres').length, 0);
  assert.equal(cappedPulls('        image: redis:7').length, 1, 'a bare image is a Docker Hub pull');
  assert.equal(cappedPulls('        image: postgres:17').length, 0, 'listed, with its reason');
});
