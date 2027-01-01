/**
 * Prevention for bug 29 Dec 2026 (record-payment-twice.test.tsx): one payment recorded twice,
 * 28 seconds apart, two real receipts. It wasn't caught because tests only checked what ONE
 * press of Save sends, never what a second press does, and nothing tied every way of recording
 * a payment by hand to one rule.
 *
 * This guards the whole kind, so a new form or a new insert can't bring it back:
 * 1. Server: every payment a studio records by hand carries the form's key
 *    (requestKeyColumn), and each entry point returns the payment already recorded for that key
 *    before it records anything (alreadyRecorded).
 * 2. App: everything that calls record-payment / record-job-payment sends `request_key`, or is
 *    listed below with the reason the server already refuses a second one.
 * 3. App: every button that records a payment is off from the very first click
 *    (useRecordRequestKey's press, or a pressed ref).
 * 4. Refunds, the same kind (#1222): the refund row carries the key, process-refund looks for the
 *    refund already made first, every caller sends the key (or can only refund in full), and the
 *    refund buttons are off from the first click.
 * Run: pnpm -C apps/web test record-payment-once-guard
 */
import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

const repo = resolve(__dirname, '../../../..');
const read = (p: string) => readFileSync(join(repo, p), 'utf8');

/** Where a studio records a payment by hand (manual: cash, bank transfer, Bit, PayPal). */
const HAND_RECORDED = [
  'supabase/functions/record-payment/index.ts',
  'supabase/functions/record-job-payment/index.ts',
  'supabase/functions/_shared/payments/record-manual-renewal.ts',
  'supabase/functions/_shared/payments/record-standalone-payment.ts',
];
const ENTRY_POINTS = ['supabase/functions/record-payment/index.ts', 'supabase/functions/record-job-payment/index.ts'];

/** Each `.from("payments").insert({...})`, up to its `.select(` (or the end of the statement). */
function paymentInserts(src: string): string[] {
  const out: string[] = [];
  const re = /\.from\("payments"\)\s*\.insert\(/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(src))) {
    const rest = src.slice(m.index);
    const end = rest.search(/\.select\(|;\n/);
    out.push(rest.slice(0, end === -1 ? 4000 : end));
  }
  return out;
}

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return name === '__tests__' || name === 'demo' || name === 'node_modules' ? [] : walk(full);
    return /\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name) ? [full] : [];
  });
}
const appFiles = walk(join(repo, 'apps/web/src')).map((f) => ({ path: relative(repo, f), src: readFileSync(f, 'utf8') }));

/**
 * Callers that don't send a key, and why a second press can't make a second payment there:
 * the server refuses it by the record's own status.
 */
const NO_KEY_NEEDED: Record<string, string> = {
  // A first payment for an enrolment still pending payment: record-payment refuses a second
  // ("Payment already recorded" / "not pending payment").
  'apps/web/src/features/enrolment/lib/adminEnrolmentService.ts': 'enrolment status',
  // A payment due on a project: once paid, record-job-payment refuses it ("Request is paid").
  'apps/web/src/features/jobs/services/jobPaymentService.ts': 'payment request status',
};

describe('one Save records one payment (bug 29 Dec 2026), for every way of recording', () => {
  it('every payment recorded by hand carries the form key', () => {
    const missing: string[] = [];
    for (const path of HAND_RECORDED) {
      const src = read(path);
      for (const insert of paymentInserts(src)) {
        // An insert of a prepared row: the row builder must carry the key.
        const prepared = /\.insert\(\s*row\s*\)/.test(insert);
        const ok = prepared ? /requestKeyColumn\(input\.requestKey\)/.test(src) : /requestKeyColumn\(/.test(insert);
        if (!ok) missing.push(`${path}: ${insert.split('\n')[0].trim()}`);
      }
      expect(paymentInserts(src).length, `${path} has no payment insert: update this list`).toBeGreaterThan(0);
    }
    expect(missing).toEqual([]);
  });

  it('each entry point returns the payment already recorded for the key before recording', () => {
    for (const path of ENTRY_POINTS) {
      const src = read(path);
      const check = src.indexOf('alreadyRecorded(service, tenantId');
      const firstInsert = Math.min(
        ...['.from("payments")\n', 'recordStandalonePayment(service', 'record_job_request_part', 'recordManualRenewal(service']
          .map((s) => src.indexOf(s))
          .filter((i) => i >= 0),
      );
      expect(check, `${path} never looks for the payment already recorded`).toBeGreaterThan(-1);
      expect(check, `${path} records before it looks for the payment already recorded`).toBeLessThan(firstInsert);
      expect(src).toMatch(/REQUEST_KEY_SHAPE|StandalonePaymentSchema/);
    }
  });

  it('everything in the app that records a payment by hand sends the key, or the server refuses a second', () => {
    const callers = appFiles.filter((f) => /['"]record-(job-)?payment['"]/.test(f.src));
    expect(callers.length).toBeGreaterThan(0);
    const unkeyed = callers.filter((f) => !/request_key/.test(f.src) && !(f.path in NO_KEY_NEEDED)).map((f) => f.path);
    expect(unkeyed).toEqual([]);
  });

  it('refunds: one press gives back once', () => {
    const refund = read('supabase/functions/_shared/payments/refund-payment.ts');
    const inserts = paymentInserts(refund);
    expect(inserts.length).toBeGreaterThan(0);
    expect(inserts.filter((i) => !/requestKeyColumn\(/.test(i))).toEqual([]);

    const entry = read('supabase/functions/process-refund/index.ts');
    expect(entry).toMatch(/REQUEST_KEY_SHAPE/);
    expect(entry).toMatch(/processRefundRequest\(service/);
    // The press itself, moved to process-refund-request.ts (1 Jan 2027).
    const press = read('supabase/functions/_shared/payments/process-refund-request.ts');
    const check = press.indexOf('alreadyRecorded(service, tenantId');
    expect(check).toBeGreaterThan(-1);
    expect(check).toBeLessThan(press.indexOf('refundPayment(service'));

    // A full refund only: a second press finds nothing left to give back.
    const FULL_REFUND_ONLY = ['apps/web/src/features/scheduling/appointmentsService.ts'];
    const callers = appFiles.filter((f) => /['"]process-refund['"]/.test(f.src));
    expect(callers.length).toBeGreaterThan(0);
    expect(callers.filter((f) => !/request_key/.test(f.src) && !FULL_REFUND_ONLY.includes(f.path)).map((f) => f.path)).toEqual([]);

    const buttons = appFiles.filter((f) => f.path.endsWith('.tsx') && /finance\.refund_payment\.submit|pages\.jobs\.payments\.manual\.confirmRefund/.test(f.src));
    expect(buttons.length).toBeGreaterThan(0);
    expect(buttons.filter((f) => !/\.press\(|pressed\.current/.test(f.src)).map((f) => f.path)).toEqual([]);
  });

  it('every button that records a payment is off from the very first click', () => {
    const saveButtons = appFiles.filter(
      (f) =>
        f.path.endsWith('.tsx') &&
        /finance\.record_payment\.submit|class_cards\.person\.sell_submit|pages\.jobs\.payments\.manual\.confirmPaid/.test(f.src),
    );
    expect(saveButtons.length).toBeGreaterThan(0);
    const unguarded = saveButtons.filter((f) => !/\.press\(|pressed\.current/.test(f.src)).map((f) => f.path);
    expect(unguarded).toEqual([]);
  });
});
