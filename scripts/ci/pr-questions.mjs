#!/usr/bin/env node
/**
 * The six questions in the pull request template must have an answer (CLAUDE.md, "Always").
 * They are the rules no program can check: whether something happens twice, what a failure does.
 * "None: only wording" is an answer; an empty one, or "yes", "n/a" or "done" alone, is not.
 *
 *   PR_NUMBER=12 GITHUB_REPOSITORY=owner/repo GITHUB_TOKEN=… node scripts/ci/pr-questions.mjs [--warn]
 *
 * Reads the description as it is now, so after filling it in, press "Re-run failed jobs".
 */
import { fileURLToPath } from 'node:url';

export const QUESTIONS = ['Twice', 'Bad input', 'Failures', 'Tests', 'Private details', 'Second look'];
const EMPTY = /^(yes|no|none|n\/?a|na|done|ok|tbd|todo|-|\.|…|\.\.\.)?[.!]?$/i;

/** Which questions have no real answer in a pull request description. */
export function unanswered(body) {
  const text = String(body ?? '').replace(/<!--[\s\S]*?-->/g, '').replace(/\r/g, '');
  return QUESTIONS.filter((q) => {
    const m = text.match(new RegExp(String.raw`^[ \t]*[-*][ \t]*\*\*${q}:?\*\*[ \t]*(?:\([^)\n]*\))?[ \t]*:?[ \t]*([\s\S]*?)(?=\n[ \t]*[-*][ \t]*\*\*(?:${QUESTIONS.join('|')}):?\*\*|\n#|$(?![\s\S]))`, 'im'));
    return !m || EMPTY.test(m[1].trim());
  });
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const warnOnly = process.argv.includes('--warn');
  const { PR_NUMBER, GITHUB_REPOSITORY, GITHUB_TOKEN } = process.env;
  const res = await fetch(`https://api.github.com/repos/${GITHUB_REPOSITORY}/pulls/${PR_NUMBER}`, {
    headers: { accept: 'application/vnd.github+json', authorization: `Bearer ${GITHUB_TOKEN}` },
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) {
    console.log(`::error::Could not read the pull request (HTTP ${res.status}). Re-run this job.`);
    process.exit(1);
  }
  const missing = unanswered((await res.json()).body);
  for (const q of missing) console.log(`::${warnOnly ? 'warning' : 'error'}::"${q}" has no answer in the description. The questions are in .github/PULL_REQUEST_TEMPLATE.md.`);
  if (missing.length) console.log('\nAnswer them in the description, then press "Re-run failed jobs".');
  else console.log('All six questions are answered.');
  process.exit(missing.length && !warnOnly ? 1 : 0);
}
