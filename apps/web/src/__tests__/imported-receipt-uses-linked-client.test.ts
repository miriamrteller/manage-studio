import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

// Bug (24 Dec 2026): a receipt for an old income row found its client only by the email typed,
// so a row linked to a client could make a second client. The linked client comes first, and
// the row stays linked to whoever its receipt went to.
const src = readFileSync(resolve(__dirname, '../../../../supabase/functions/send-imported-receipts/index.ts'), 'utf8');

describe('Send receipt uses the client the row is linked to', () => {
  it('reads the row link and looks it up before the email', () => {
    expect(src).toMatch(/ROW_COLUMNS =[\s\S]*person_id/);
    expect(src.indexOf('row.person_id')).toBeGreaterThan(-1);
    expect(src.indexOf('row.person_id')).toBeLessThan(src.indexOf('.ilike("email"'));
  });
  it('keeps the row linked to the client its receipt went to', () => {
    expect(src).toMatch(/update\(\{ payment_id: paymentId, payer_email: params\.email \?\? row\.payer_email, person_id: personId/);
  });
});
