/**
 * Prevention for bug 30 Dec 2026 (#1281): Record payment, pressed before the client's open items had
 * loaded, saved the money as "Other", away from the booking it paid for, which then still showed
 * as owed. The same gap was in Ask for a payment (a link not tied to what is owed).
 *
 * The kind of bug: a form that records or asks for money picks what it is for from data that is
 * still loading, and its Save can be pressed before that data arrives. Rule: in every screen that
 * sends money (record-payment, record-job-payment, Ask for a payment), each loading flag it reads
 * must hold its Save button (directly, or through the `ready` value the button uses).
 * A form where waiting is wrong on purpose says why: `// ok(waits-for-what-is-owed): why`.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const SRC = join(__dirname, '..');
const SENDS_MONEY = /functions\.invoke\(\s*['"](record-payment|record-job-payment)['"]|\baskForPayment\(|\brecordPaymentRequest\(/;

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === '__tests__' || name === 'demo' ? [] : files(path);
    return path.endsWith('.tsx') ? [path] : [];
  });
}

/** What is true while data loads: `{ isLoading }` from a hook, `x.isLoading`, and every query `x` whose `x.data` is read. */
export function loadingNames(text: string): string[] {
  const names = new Set<string>();
  if (/\{[^}]*\bisLoading\b[^}]*\}\s*=\s*use\w+\(/.test(text)) names.add('isLoading');
  for (const m of text.matchAll(/\b(\w+)\.isLoading\b/g)) if (m[1] !== 'mutation') names.add(`${m[1]}.isLoading`);
  // A query whose data the form reads: what it is for can still be on its way.
  for (const m of text.matchAll(/const (\w+)\s*=\s*use\w+\(/g)) if (text.includes(`${m[1]}.data`)) names.add(`${m[1]}.isLoading`);
  return [...names];
}

/** The `disabled` of each button that shows the send in progress (isLoading={... isPending/saving ...}). */
export function saveDisabled(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(/<Button\b([^>]*?)>/gs)) {
    const props = m[1];
    if (!/isLoading=\{[^}]*(isPending|saving)/.test(props)) continue;
    const d = props.match(/disabled=\{([^}]*)\}/);
    if (d) out.push(d[1]);
  }
  return out;
}

export function missingWaits(text: string): string[] {
  if (text.includes('ok(waits-for-what-is-owed)')) return [];
  const ready = text.match(/const ready\s*=([^;]*);/)?.[1] ?? '';
  const loading = loadingNames(text);
  return saveDisabled(text).flatMap((expr) => {
    const held = expr + (/\bready\b/.test(expr) ? ready : '');
    return loading.filter((name) => {
      // A flag made from another one counts through what it is made from.
      const made = [...text.matchAll(new RegExp(`const (\\w+)\\s*=[^;\\n]*\\b${name.replace('.', '\\.')}\\b`, 'g'))].map((x) => x[1]);
      return ![name, ...made].some((n) => held.includes(n));
    });
  });
}

describe('money forms wait for what is owed before Save (prevention for bug 30 Dec 2026)', () => {
  it('finds the screens that send money', () => {
    const found = files(SRC).filter((f) => SENDS_MONEY.test(readFileSync(f, 'utf8')));
    expect(found.some((f) => f.endsWith('RecordAnyPaymentForm.tsx'))).toBe(true);
    expect(found.some((f) => f.endsWith('AskForPaymentDialog.tsx'))).toBe(true);
  });

  it('every loading flag holds Save', () => {
    const problems = files(SRC)
      .map((f) => ({ f: f.replace(SRC, 'src'), text: readFileSync(f, 'utf8') }))
      .filter(({ text }) => SENDS_MONEY.test(text))
      .flatMap(({ f, text }) => missingWaits(text).map((name) => `${f}: Save can be pressed while ${name}`));
    expect(problems).toEqual([]);
  });

  it('catches the 30 Dec form as it was, and passes it as it is now', () => {
    const before = `
      const openItems = useOpenItems(person?.id ?? null);
      const open = openItems.data ?? [];
      const ready = payer !== null && amountMinor !== null;
      <Button disabled={!ready || once.saving || mutation.isPending} isLoading={once.saving || mutation.isPending}>`;
    expect(missingWaits(before)).toEqual(['openItems.isLoading']);
    const after = `
      const openItems = useOpenItems(person?.id ?? null);
      const open = openItems.data ?? [];
      const itemsLoading = person !== null && openItems.isLoading;
      const ready = payer !== null && !itemsLoading && amountMinor !== null;
      <Button disabled={!ready || once.saving || mutation.isPending} isLoading={once.saving || mutation.isPending || itemsLoading}>`;
    expect(missingWaits(after)).toEqual([]);
    const ask = `
      const { choices, isLoading } = useAskChoices(person?.id ?? null);
      <Button type="submit" disabled={!person || send.isPending} isLoading={send.isPending}>`;
    expect(missingWaits(ask)).toEqual(['isLoading']);
  });
});
