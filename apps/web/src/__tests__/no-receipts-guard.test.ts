/**
 * Guard (owner, 29 Dec 2026): a client with "No receipts sent, and no sign-in" gets nothing about receipts.
 *
 * Receipts reach clients in three ways, and each new piece of code can add one: our own email, a
 * payment service that emails the receipt to the address it is given, and a way in to the studio's
 * page. So these check the whole kind, not today's list:
 *  1. a file that emails and reads a receipt asks getsNoReceipts first;
 *  2. a file that hands a client's email to a payment or invoicing service minds the tick;
 *  3. a file that makes or opens a sign-in minds the tick.
 * A file that never reaches a studio's client is listed with the reason.
 */
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = path.resolve(__dirname, '../../../../supabase/functions');

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) return ['email-dist', 'node_modules', '__tests__'].includes(e.name) ? [] : sourceFiles(p);
    return p.endsWith('.ts') && !p.endsWith('.test.ts') ? [p] : [];
  });
}
const code = (src: string) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
const files = sourceFiles(ROOT).map((f) => ({
  f: path.relative(ROOT, f).split(path.sep).join('/'),
  src: code(readFileSync(f, 'utf8')),
}));

const MINDS_THE_TICK = /\b(getsNoReceipts|signInIsOffFor|signInEmailIsOff|noReceipts|no_receipts_or_sign_in)\b/;

const RULES = [
  {
    name: 'an emailed receipt',
    finds: (src: string) =>
      /\b(sendHtmlEmail|sendTemplatedEmail|sendAppEmail)\b/.test(src) &&
      /\b(invoice_url|document_pdf_path|receipt_link_token|external_document_number)\b/.test(src),
    known: '_shared/payments/send-payment-document-client-email.ts',
    exempt: {
      '_shared/payments/send-payment-document-admin-email.ts': "the studio's own copy",
      '_shared/payments/receipt-test-email.ts': 'a test that goes only to the studio admin who pressed it',
      '_shared/payments/takbull/platform-hq-ledger.ts': 'OpalSwift charging a studio, not a studio charging a client',
    },
  },
  {
    name: "a client's email given to a payment or invoicing service",
    finds: (src: string, f: string) =>
      /^_shared\/(payments|invoicing)\//.test(f) && /\b[eE]mails?\s*:\s*[^;\n]*\b(customer|payer|contact|meta|client|person)\w*[!?]?\.\w*[eE]mail/.test(src),
    known: '_shared/payments/providers/ypay.ts',
    exempt: {
      '_shared/payments/providers/tranzila.ts': 'the address is never set on a client charge',
      '_shared/payments/ypay/document.ts': 'YPay needs an address; its own email is always off here (mail: false)',
      '_shared/payments/providers/invoice4u.ts': 'the address comes from invoice4u/customer.ts, which has none for a ticked client',
      '_shared/payments/providers/takbull.ts': 'the address comes from takbull/payer.ts, which has none for a ticked client',
      '_shared/payments/takbull/platform-billing-charge.ts': 'OpalSwift charging a studio',
      '_shared/payments/takbull/platform-setup-offer.ts': 'OpalSwift charging a studio',
      '_shared/payments/takbull/platform-billing.ts': 'OpalSwift charging a studio',
    },
  },
  {
    name: 'a sign-in made or opened',
    finds: (src: string) => /\.auth\.admin\.(createUser|generateLink|inviteUserByEmail)\(|\.auth\.signInWithOtp\(/.test(src),
    known: '_shared/client-login.ts',
    exempt: {
      'platform-support-session/index.ts': "OpalSwift's own support login",
      'provision-studio/index.ts': "a studio's owner",
      '_shared/sign-in-code-without-check.ts': 'its email goes through send-auth-email, which minds the tick',
      '_shared/own-studio-link.ts': 'its email goes through send-auth-email, which minds the tick',
    },
  },
] as const;

describe('no receipts or sign-in: every way to a client minds the tick', () => {
  for (const rule of RULES) {
    const exempt = rule.exempt as Record<string, string>;
    const found = files.filter(({ f, src }) => rule.finds(src, f));

    it(`${rule.name}: the scan finds what it should`, () => {
      expect(found.map((x) => x.f)).toContain(rule.known);
    });
    it(`${rule.name}: each place minds the tick`, () => {
      expect(found.filter(({ f, src }) => !(f in exempt) && !MINDS_THE_TICK.test(src)).map((x) => x.f)).toEqual([]);
    });
  }

  it('Invoice4U gets no address for a ticked client', () => {
    expect(files.find((x) => x.f === '_shared/payments/invoice4u/customer.ts')?.src).toMatch(/no_receipts_or_sign_in === true \? null/);
  });

  it('Takbull gets no address for a ticked client', () => {
    expect(files.find((x) => x.f === '_shared/payments/takbull/payer.ts')?.src).toMatch(/no_receipts_or_sign_in === true \? null/);
  });

  it('the email that signs a client in minds the tick', () => {
    expect(files.find((x) => x.f === 'send-auth-email/index.ts')?.src).toMatch(/\bsignInEmailIsOff\(/);
  });

  it('YPay itself never emails a document we made', () => {
    const doc = files.find((x) => x.f === '_shared/invoicing/providers/ypay.ts')!.src;
    expect(doc).toMatch(/\bmail: false\b/);
    expect(doc).not.toMatch(/\bmail: (?!false)/);
  });
});
