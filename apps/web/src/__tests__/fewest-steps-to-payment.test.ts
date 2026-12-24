import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Fewest steps possible to payment (owner rule, 11 Nov and 23 Dec 2026; root CLAUDE.md).
 * A guard for the whole kind of mistake, not one page: the client's pay pages open straight
 * from a secure link, with no sign-in and nothing to fill in, and the studio asks for money
 * from one sheet. If one of these fails, a step was added in front of payment: take it out,
 * or ask the owner first (it is her rule).
 */
const src = (path: string) => readFileSync(resolve(__dirname, '..', path), 'utf8');

/** What the client sees between the link and the card page. A tick on the same page is fine. */
const CLIENT_PAY_SCREENS = [
  'pages/PayRequestPage.tsx',
  'features/jobs/components/PublicPayRequest.tsx',
  'pages/EnrolPayPage.tsx',
  'features/enrolment/components/TokenCompletionView.tsx',
  'features/enrolment/components/CheckoutPaymentShell.tsx',
];

/** The links clients get by email: they must open without signing in. */
const SIGNED_PAY_ROUTES = ["'pay/:token'", "'enrol/pay/:engagementId'", "'photo-order/:token'"];

describe('fewest steps to payment', () => {
  it.each(CLIENT_PAY_SCREENS)('%s asks the client to fill in nothing', (file) => {
    const code = src(file);
    expect(code).not.toMatch(/<(input|Input|select|Select|textarea|Textarea)\b/);
    expect(code).not.toMatch(/\brequired\b(?!\s*:)/);
    expect(code).not.toMatch(/<form\b/);
  });

  it('opens every emailed pay link without a sign-in', () => {
    const router = src('router.tsx');
    for (const route of SIGNED_PAY_ROUTES) {
      const line = router.split('\n').find((l) => l.includes(`path: ${route}`));
      expect(line, `${route} is in the router`).toBeTruthy();
      expect(line).not.toMatch(/<(Parent|Student|Admin|Teacher|SuperAdmin)Route\b/);
    }
  });

  it('asks for a payment from one sheet with one button', () => {
    const sheet = src('features/ask-payment/AskForPaymentDialog.tsx');
    expect(sheet.match(/<form\b/g)).toHaveLength(1);
    expect(sheet.match(/type="submit"/g)).toHaveLength(1);
    // Nothing on it is required: the amount and words start filled in where OpalSwift knows them.
    expect(sheet).not.toMatch(/\brequired\b(?!\s*:)/);
  });

  // 24 Dec 2026: the pay page dropped its token from the address, so a reload lost the payment (#927).
  it.each(CLIENT_PAY_SCREENS)('%s keeps its secure link through a reload', (file) => {
    const code = src(file);
    const strips = /\.delete\(['"]t['"]\)|history\.replaceState\(/.test(code);
    if (strips) expect(code, 'keep the token (keepPayLinkToken) before taking it out of the address').toMatch(/\bkeepPayLinkToken\(/);
  });

  it('reads a kept link back when the address has none', () => {
    expect(src('pages/EnrolPayPage.tsx')).toMatch(/\bkeptPayLinkToken\(/);
  });

  // 24 Dec 2026: a returning guest was told to sign in, and couldn't reach payment (#924).
  it('never leaves a guest with "Sign in" as the only way on to payment', () => {
    for (const file of [
      'features/enrolment/components/select-student/NewFamilyForm.tsx',
      'features/enrolment/components/select-student/NewAdultForm.tsx',
    ]) {
      const prompts = src(file).split('<GuestExistingAccountPrompt').slice(1);
      expect(prompts.length, `${file} shows the prompt`).toBeGreaterThan(0);
      for (const p of prompts) expect(p.slice(0, p.indexOf('/>')), file).toMatch(/onEmailLink=/);
    }
  });
});
