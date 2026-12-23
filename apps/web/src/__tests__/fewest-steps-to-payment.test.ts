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
});
