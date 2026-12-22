#!/usr/bin/env node
/**
 * Workflow inputs are null on every event except workflow_dispatch, and GitHub
 * expressions treat null as equal to false. So `inputs.x != false` is false on
 * a push, workflow_run or schedule run, which silently turned off the Edge
 * Function and web deploys of every automatic release (16-21 Dec 2026).
 *
 * Refuses `inputs.<name> != false` and `inputs.<name> == false` in any workflow
 * that can also run from another event. Write the default for other events
 * explicitly instead, e.g.
 *   ${{ github.event_name != 'workflow_dispatch' || inputs.deploy_web }}
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const RISKY = /inputs\.([A-Za-z0-9_-]+)\s*(!=|==)\s*false\b/g;

/** True when the workflow runs from anything besides workflow_dispatch / workflow_call. */
export function hasNonDispatchTrigger(text) {
  const on = text.match(/^on:\s*\n((?:[ \t]+.*\n|\s*\n)*)/m);
  if (!on) return /^on:\s*\[?.*(push|pull_request|schedule|workflow_run)/m.test(text);
  const keys = [...on[1].matchAll(/^ {2}([a-z_]+):/gm)].map((m) => m[1]);
  return keys.some((k) => k !== 'workflow_dispatch' && k !== 'workflow_call');
}

export function checkInputs(files) {
  const errors = [];
  for (const [path, text] of Object.entries(files)) {
    if (!hasNonDispatchTrigger(text)) continue;
    text.split('\n').forEach((line, i) => {
      for (const m of line.matchAll(RISKY)) {
        errors.push(`${path}:${i + 1}: "inputs.${m[1]} ${m[2]} false" is wrong on non-dispatch events (inputs are null, and null == false). Use github.event_name != 'workflow_dispatch' || inputs.${m[1]}`);
      }
    });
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
  const errors = checkInputs(loadWorkflows(root));
  for (const e of errors) console.error(`::error::${e}`);
  process.exit(errors.length ? 1 : 0);
}
