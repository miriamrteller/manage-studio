/**
 * React Email cannot render inside the Edge runtime: there react and react-dom resolve to
 * different versions, and every send fails with "Objects are not valid as a React child"
 * (health declaration and form reminders, fixed in #593). The fix moved one template to a
 * pre-rendered shell; any other template sent from an Edge Function still takes the React
 * path. So every template sent with sendRenderedEmail must have a shell branch in
 * supabase/functions/_shared/email-send.ts. The ones still on the React path are listed
 * below until each is checked and moved; a new one fails here.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const ROOT = join(__dirname, '../../../..');
const FUNCTIONS = join(ROOT, 'supabase/functions');

/** Still rendered with React Email inside Edge. Each needs checking on live and a shell. */
const REACT_PATH_TO_MOVE = ['CLASS_CANCELLATION', 'ENROLMENT_AGE_REVIEW_REQUESTED', 'OTP', 'WAIVER_CANCELLED'];

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) {
      if (name !== 'email-dist' && name !== 'node_modules') walk(p, out);
    } else if (p.endsWith('.ts') && !p.endsWith('.test.ts')) out.push(p);
  }
  return out;
}

function shellTemplates(): Set<string> {
  const src = readFileSync(join(FUNCTIONS, '_shared/email-send.ts'), 'utf8');
  return new Set([...src.matchAll(/renderInput\.templateName === EMAIL_TEMPLATE_NAMES\.([A-Z_]+)/g)].map((m) => m[1]));
}

/** template → files that send it with sendRenderedEmail */
function sentTemplates(): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const file of walk(FUNCTIONS)) {
    const src = readFileSync(file, 'utf8');
    for (const call of src.matchAll(/\bsendRenderedEmail\s*\(/g)) {
      const body = src.slice(call.index, (call.index ?? 0) + 1200);
      const m = body.match(/templateName:\s*(?:EMAIL_TEMPLATE_NAMES\.([A-Z_]+)|["']([a-z_]+)["']|([A-Za-z_.]+))/);
      if (!m) continue;
      const name = m[1] ?? (m[2] ? m[2].toUpperCase() : `dynamic:${m[3]}`);
      out.set(name, [...(out.get(name) ?? []), relative(ROOT, file)]);
    }
  }
  return out;
}

describe('emails sent from Edge Functions use pre-rendered shells', () => {
  it('every template sent with sendRenderedEmail has a shell, or is listed to move', () => {
    const shells = shellTemplates();
    const missing = [...sentTemplates().entries()]
      .filter(([name]) => !name.startsWith('dynamic:') && !shells.has(name) && !REACT_PATH_TO_MOVE.includes(name))
      .map(([name, files]) => `${name} (${files.join(', ')})`);
    expect(missing).toEqual([]);
  });

  it('the to-move list holds only templates still on the React path', () => {
    const shells = shellTemplates();
    const sent = sentTemplates();
    expect(REACT_PATH_TO_MOVE.filter((n) => shells.has(n) || !sent.has(n))).toEqual([]);
  });
});
