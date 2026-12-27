import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { MAX_RECEIPTS_PER_REQUEST } from '@shared/importedReceipts';

// Bug (27 Dec 2026): "Send receipts" sent 50 old payments in one request, and each one waits
// for its receipt to be issued and emailed. An Edge Function must answer within 150 seconds on
// the Free plan (https://supabase.com/docs/guides/functions/limits), so a slow invoicing service
// could cut a group off and show the studio an error part way. A group must fit even when every
// receipt takes as long as a slow answer.

const FUNCTION_LIMIT_S = 150;
/** A slow receipt: token, the invoicing service's answer, then our email. */
const SLOW_RECEIPT_S = 10;

describe('a group of receipts fits in the function time limit', () => {
  it('sends few enough per request to finish even when every receipt is slow', () => {
    expect(MAX_RECEIPTS_PER_REQUEST * SLOW_RECEIPT_S).toBeLessThanOrEqual(FUNCTION_LIMIT_S * 0.8);
  });

  it('the server takes the same group size as the app sends', () => {
    const server = readFileSync(join(__dirname, '../../../../supabase/functions/_shared/payments/imported-receipt.ts'), 'utf8');
    expect(server).toMatch(/\.max\(MAX_RECEIPTS_PER_REQUEST\)/);
  });
});
