/**
 * Every form keeps what is typed until it is saved (owner, 29 Dec 2026: "Do not ever want [a studio]
 * to spend time putting in info into the system and then it disappearing"). A component with a text
 * box, or three or more typed fields, uses one of:
 *   useKeptTyping (+ <KeptTyping>)     a form with a Save button
 *   useSavedField / SavedEmailField    a field that saves itself as it is typed
 * or is listed below with the reason it needs neither.
 * Run: pnpm -C apps/web test kept-typing-guard.test.ts
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC = resolve(__dirname, '..');

const NOT_NEEDED: Record<string, string> = {
  'components/ui/form.tsx': 'the building block itself',
  'components/ui/textarea.tsx': 'the building block itself',
  'features/assistant/AssistantPanel.tsx': 'a one-line question, answered at once',
  'features/auth/components/SignupStep1.tsx': 'holds a password, which is never kept',
  'features/crm/components/LeadQuestionFields.tsx': 'part of InquiryForm, which keeps it',
  'features/enrolment/components/AgeOverridePanel.tsx': 'a reason for one person and class, part of the enrolment steps',
  'features/enrolment/components/SignerDetailsForm.tsx': 'holds an ID number and a signature, which are never kept',
  'features/paste-message/PasteMessage.tsx': 'pasted text; the form it fills keeps the result',
  'features/people/components/PersonFormFields.tsx': 'part of PersonForm, which keeps it',
  'features/quotes/components/QuoteLineRow.tsx': 'part of QuoteEditor, which keeps it',
  'features/quotes/components/QuoteTermsFields.tsx': 'part of QuoteEditor, which keeps it',
  'features/scheduling/components/PackageBookingFields.tsx': 'part of BookingServicesPage, which keeps it',
  'features/finance-admin/receipts/ReceiptsPage.tsx': 'a search and filters over a list; nothing is saved',
  'features/receipts/ReceiptEmailBoxes.tsx': 'the comment is part of the forms that record a payment, which keep it',
  'features/settings/components/OfflinePaymentsSettingsForm.tsx': 'holds bank account details, which are never kept',
  'features/settings/components/WebsiteFormSettings.tsx': 'only builds code to copy; nothing is saved',
};

/** Nothing to call once saved. */
const SAVES_BY_LEAVING = new Set([
  // Its text empties by itself once saved, which clears what is kept.
  'features/finance-admin/import/StillToDo.tsx',
  // Kept for this tab only, and a declined quote has no box to show it in.
  'features/quotes/components/public/PublicQuoteActions.tsx',
]);
/** The notice is shown by the forms inside it. */
const NOTICE_INSIDE = new Set(['features/enrolment/components/StepSelectStudent.tsx']);

function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    if (e.isDirectory()) return e.name === '__tests__' || e.name === 'demo' ? [] : files(join(dir, e.name));
    return e.name.endsWith('.tsx') ? [join(dir, e.name)] : [];
  });
}

/** A tag's own text, up to the ">" that closes it (never one inside {…}). */
function tag(source: string, from: number): string {
  let depth = 0;
  for (let i = from; i < source.length; i++) {
    if (source[i] === '{') depth++;
    else if (source[i] === '}') depth--;
    else if (source[i] === '>' && depth === 0 && source[i - 1] !== '=') return source.slice(from, i);
  }
  return source.slice(from);
}

const NOT_TYPED = /type="(checkbox|radio|file|search|color|range|hidden|submit|button|password)"/;

function holdsTyping(source: string): boolean {
  if (/<(textarea|Textarea)\b/.test(source)) return true;
  const typed = [...source.matchAll(/<(input|Input)\b/g)].filter((m) => !NOT_TYPED.test(tag(source, m.index)));
  return typed.length >= 3 || [...source.matchAll(/\bregister\(/g)].length >= 3;
}

const keeps = (source: string) => /\b(useKeptTyping|useSavedField|SavedEmailField)\b/.test(source);

const all = files(SRC).map((path) => ({ name: relative(SRC, path).replace(/\\/g, '/'), source: readFileSync(path, 'utf8') }));

describe('nothing typed is lost', () => {
  it('every form keeps what is typed until it is saved', () => {
    const missing = all.filter((f) => holdsTyping(f.source) && !keeps(f.source) && !(f.name in NOT_NEEDED)).map((f) => f.name);
    expect(missing, 'Add useKeptTyping and <KeptTyping> (see hooks/useKeptTyping.ts)').toEqual([]);
  });

  it('a form that keeps typing says so, and stops once it is saved', () => {
    const using = all.filter((f) => /\buseKeptTyping\(/.test(f.source));
    expect(using.length).toBeGreaterThan(40);
    expect(using.filter((f) => !/<KeptTyping\b/.test(f.source) && !NOTICE_INSIDE.has(f.name)).map((f) => f.name)).toEqual([]);
    expect(using.filter((f) => !/\bdone\b/.test(f.source) && !SAVES_BY_LEAVING.has(f.name)).map((f) => f.name)).toEqual([]);
  });

  it('the list of exceptions has no old names', () => {
    const now = new Set(all.filter((f) => holdsTyping(f.source) && !keeps(f.source)).map((f) => f.name));
    expect(Object.keys(NOT_NEEDED).filter((name) => !now.has(name))).toEqual([]);
  });

  it('the check itself finds a form', () => {
    expect(holdsTyping('<textarea value={a} />')).toBe(true);
    expect(holdsTyping('<input value={a} onChange={() => 1} /><Input value={b} /><input type="date" />')).toBe(true);
    expect(holdsTyping('<input type="checkbox" /><input type="radio" /><Input /><Input />')).toBe(false);
  });
});
