/**
 * Moving to osek murshe is one setting (owner, 31 Dec 2026: "they should not have to change anything
 * more than a single setting"; "I hope we do this for patur as well"). The business status alone
 * decides which document each payment gets, on every invoicing service. The screens read the rule
 * from packages/shared; the database holds it in a trigger. This test keeps the two the same.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  BUSINESS_STATUSES, RECEIPT_STATUSES, SALE_DOCUMENT_CODES, TAX_INVOICE_STATUSES, saleDocumentForStatus,
} from '@shared/documentForStatus';
import { LEGAL_FIELDS } from '@/legal/fields';

const MIGRATIONS = resolve(__dirname, '../../../../supabase/migrations');
/** The newest migration that defines the trigger function: what the database runs. */
function triggerBody(): string {
  const files = readdirSync(MIGRATIONS).filter((f) => f.endsWith('.sql')).sort().reverse();
  for (const f of files) {
    const sql = readFileSync(resolve(MIGRATIONS, f), 'utf8');
    const m = /FUNCTION private\.document_types_follow_business_status\(\)[\s\S]*?\$\$([\s\S]*?)\$\$/.exec(sql);
    if (m) return m[1];
  }
  throw new Error('trigger function not found');
}
const quoted = (list: string) => [...list.matchAll(/'([a-z_]+)'/g)].map((m) => m[1]).sort();

describe('the document follows the business status', () => {
  it('osek patur and not yet registered get a receipt; osek murshe and a company a tax invoice-receipt', () => {
    expect(saleDocumentForStatus('osek_patur')).toBe('receipt');
    expect(saleDocumentForStatus('not_registered')).toBe('receipt');
    expect(saleDocumentForStatus('osek_murshe')).toBe('tax_invoice_receipt');
    expect(saleDocumentForStatus('company')).toBe('tax_invoice_receipt');
  });

  it('no status, or one we do not know, decides nothing (the stored type stays)', () => {
    expect(saleDocumentForStatus(null)).toBeNull();
    expect(saleDocumentForStatus(undefined)).toBeNull();
    expect(saleDocumentForStatus('something_else')).toBeNull();
  });

  it('every status the Legal documents page offers has a document', () => {
    const offered = LEGAL_FIELDS.find((f) => f.key === 'business_status')?.options?.map((o) => o.value) ?? [];
    expect([...offered].sort()).toEqual([...BUSINESS_STATUSES].sort());
    for (const s of offered) expect(saleDocumentForStatus(s)).not.toBeNull();
  });

  it('the database trigger uses the same statuses and codes', () => {
    const body = triggerBody();
    const receipt = /IF v_status IN \(([^)]*)\)/.exec(body)?.[1] ?? '';
    const taxInvoice = /ELSIF v_status IN \(([^)]*)\)/.exec(body)?.[1] ?? '';
    expect(quoted(receipt)).toEqual([...RECEIPT_STATUSES].sort());
    expect(quoted(taxInvoice)).toEqual([...TAX_INVOICE_STATUSES].sort());
    for (const [service, codes] of Object.entries(SALE_DOCUMENT_CODES)) {
      const line = new RegExp(`NEW\\.${service}_document_type\\s*:=\\s*CASE WHEN v_receipt THEN (\\d+) ELSE (\\d+) END`).exec(body);
      expect(line, service).not.toBeNull();
      expect([Number(line![1]), Number(line![2])], service).toEqual([codes.receipt, codes.tax_invoice_receipt]);
    }
  });

  it('the trigger runs on every save, so a type written by hand can never disagree', () => {
    const sql = readdirSync(MIGRATIONS).filter((f) => f.endsWith('.sql')).sort().reverse()
      .map((f) => readFileSync(resolve(MIGRATIONS, f), 'utf8'))
      .find((s) => /CREATE TRIGGER tenants_document_types_follow_business_status/.test(s))!;
    expect(sql).toMatch(/BEFORE INSERT OR UPDATE ON tenants/);
  });
});
