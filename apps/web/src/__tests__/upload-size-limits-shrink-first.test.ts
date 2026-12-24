/**
 * Prevention for MANAGE-STUDIO-M (24 Dec 2026): a client's payment screenshot was refused for
 * being over 5 MB, because the picture was sent exactly as picked. Kind of bug: an upload with a
 * size limit that refuses a picture it could have made smaller (owner: "if a screenshot is too
 * big just shrink it").
 *
 * Every size limit on an uploaded file in the web app is found here. A file with one must either
 * shrink the picture first (one of SHRINK_HELPERS, called before the limit), or be listed in
 * NOT_SHRUNK with the reason. A new limit therefore can't go in without that choice being made.
 * Run: pnpm -C apps/web test upload-size-limits-shrink-first
 */
import { describe, expect, it } from 'vitest';

const sources = import.meta.glob(['../**/*.ts', '../**/*.tsx', '!../**/__tests__/**', '!../**/*.test.ts', '!../**/*.test.tsx'], {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;

/** Calls that make a picture fit (apps/web/src/lib/shrinkImage.ts and the helpers built on it). */
const SHRINK_HELPERS = ['shrinkImageFile(', 'preparePaymentScreenshot(', 'prepareReceiptFile('];

/** A size check on an uploaded file: `file.size > SOME_LIMIT` (or `<=`). */
const SIZE_LIMIT = /\b\w+\.size\s*(?:>|<=)\s*[A-Z][A-Z0-9_]*\b/;

/** Limits that don't shrink first, and why. Keep the reason honest; remove a row once it's fixed. */
const NOT_SHRUNK: Record<string, string> = {
  '../legal/lawyerDocuments.ts': 'PDF documents: a PDF cannot be shrunk in the browser.',
  '../features/finance-admin/import/readSpreadsheet.ts': 'Spreadsheets, not pictures.',
  '../features/saved-sheets/useSaveSheet.ts': 'Spreadsheets, not pictures.',
  '../features/finance-admin/services/expenseService.ts':
    'Receipts: ExpenseForm shrinks the photo with prepareReceiptFile before calling this; PDFs stay as they are.',
  '../features/classes/lib/offeringImageStorage.ts':
    'FOUND 24 Dec (MANAGE-STUDIO-M sweep): class cover refuses over 2 MB / 4096px, though it shrinks to 1200px anyway. Studio-side; waits for a fix.',
  '../lib/tenantLogoUpload.ts':
    'FOUND 24 Dec (MANAGE-STUDIO-M sweep): studio logo refuses over 2 MB. Shrinking as JPEG would lose a see-through background, so it needs its own fix.',
  '../features/platform/components/OperatorOnboardingWizard.tsx': 'Same studio logo limit as tenantLogoUpload.ts (see that row).',
  '../lib/monitoring/index.ts':
    'FOUND 24 Dec (MANAGE-STUDIO-M sweep): "Report a problem" screenshot refuses over 5 MB. Studio-side; waits for a fix.',
};

const withLimit = Object.entries(sources).filter(([, src]) => SIZE_LIMIT.test(src));

describe('uploads with a size limit shrink pictures first (MANAGE-STUDIO-M prevention)', () => {
  it('finds the size limits (the search itself works)', () => {
    expect(withLimit.length).toBeGreaterThanOrEqual(5);
  });

  it.each(withLimit.map(([path, src]) => [path, src] as const))('%s shrinks before its limit, or says why not', (path, src) => {
    if (NOT_SHRUNK[path]) return;
    const limitAt = src.search(SIZE_LIMIT);
    const shrinkAt = Math.min(...SHRINK_HELPERS.map((h) => src.indexOf(h)).filter((i) => i >= 0));
    expect(
      Number.isFinite(shrinkAt) && shrinkAt < limitAt,
      `${path} refuses files over a size limit without shrinking the picture first. Call preparePaymentScreenshot / shrinkImageFile before the check, or add the file to NOT_SHRUNK with the reason.`,
    ).toBe(true);
  });

  it('every NOT_SHRUNK row still has a size limit (no stale rows)', () => {
    const paths = new Set(withLimit.map(([p]) => p));
    for (const path of Object.keys(NOT_SHRUNK)) expect(paths.has(path), path).toBe(true);
  });
});
