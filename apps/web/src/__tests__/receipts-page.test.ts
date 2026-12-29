/**
 * Finance > Receipts (owner, 29 Dec 2026, choice B): every receipt in one list, filtered, and
 * Download takes exactly what the list shows, or only the ticked ones ("we only want to download a
 * filtered set").
 * Run: pnpm -C apps/web test receipts-page.test.ts
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { PaymentLogRow } from '@shared/schemas';
import { RELEASES } from '@shared/releases';
import en from '@/i18n/en.json';
import he from '@/i18n/he.json';
import { navigationConfig } from '@/components/Navigation/navigationConfig';
import { filterReceipts, periodRange, receiptsOnly, sentState, toDownload } from '@/features/finance-admin/receipts/receiptsList';

const root = resolve(__dirname, '../../../..');
const read = (p: string) => readFileSync(resolve(root, p), 'utf8');

const row = (over: Partial<PaymentLogRow>): PaymentLogRow =>
  ({
    id: 'x',
    pretax_amount_minor: 100,
    vat_amount_minor: 0,
    total_amount_minor: 100,
    currency: 'ILS',
    status: 'succeeded',
    charge_type: 'initial',
    provider: 'ypay',
    created_at: '2026-12-26T10:00:00Z',
    paid_at: '2026-12-26T10:00:00Z',
    ...over,
  }) as PaymentLogRow;

const person = (name: string) => ({ id: '00000000-0000-4000-8000-000000000001', name });
const rows = [
  row({ id: 'a', external_document_id: '1', external_document_number: '1001', person: person('Dana Levi'), document_sent_at: '2026-12-26T10:01:00Z' }),
  row({ id: 'b', external_document_id: '2', external_document_number: '1002', person: person('אבי מור'), document_send_after_issue: false }),
  row({ id: 'c', external_document_id: '3', external_document_number: '1003', person: person('Dana Ross'), charge_type: 'refund' }),
  row({ id: 'd', provider: 'manual', payment_method: 'cash', person: person('Dana Kay') }),
];
const tenant = { invoicing_provider: 'ypay' };

describe('the list', () => {
  it('holds only payments that have a receipt', () => {
    expect(receiptsOnly(rows, tenant).map((r) => r.id)).toEqual(['a', 'b', 'c']);
  });

  it('finds by name (Hebrew too) or receipt number, and by sent or not, receipt or refund', () => {
    const all = receiptsOnly(rows, tenant);
    const f = (o: Partial<Parameters<typeof filterReceipts>[1]>) =>
      filterReceipts(all, { search: '', sent: 'all', kind: 'all', ...o }).map((r) => r.id);
    expect(f({ search: 'dana' })).toEqual(['a', 'c']);
    expect(f({ search: 'אבי' })).toEqual(['b']);
    expect(f({ search: '1002' })).toEqual(['b']);
    expect(f({ sent: 'sent' })).toEqual(['a']);
    expect(f({ sent: 'not_sent' })).toEqual(['b', 'c']);
    expect(f({ kind: 'refund' })).toEqual(['c']);
    expect(f({ kind: 'receipt', search: 'dana' })).toEqual(['a']);
  });

  it('says nothing about sending for receipts made before sends were written down', () => {
    expect(sentState(row({ paid_at: '2026-11-01T10:00:00Z' }))).toBe('unknown');
  });

  it('own dates are used as typed', () => {
    expect(periodRange({ mode: 'dates', from: '2026-12-03', to: '2026-12-09' })).toEqual({ from: '2026-12-03', to: '2026-12-09' });
    expect(periodRange({ mode: 'month', value: '2026-11' })).toEqual({ from: '2026-11-01', to: '2026-11-30' });
  });
});

describe('Download takes only the filtered set (owner, 29 Dec 2026)', () => {
  const shown = [rows[0], rows[1]];

  it('nothing ticked: exactly what the list shows', () => {
    expect(toDownload(shown, new Set()).map((r) => r.id)).toEqual(['a', 'b']);
  });

  it('some ticked: only those', () => {
    expect(toDownload(shown, new Set(['b'])).map((r) => r.id)).toEqual(['b']);
  });

  it('a ticked receipt the filters now hide is never taken', () => {
    expect(toDownload(shown, new Set(['c'])).map((r) => r.id)).toEqual(['a', 'b']);
    expect(toDownload(shown, new Set(['b', 'c'])).map((r) => r.id)).toEqual(['b']);
  });

  it('the page downloads what toDownload gives, and the file list holds the same rows', () => {
    const page = read('apps/web/src/features/finance-admin/receipts/ReceiptsPage.tsx');
    expect(page).toContain('const chosen = toDownload(shown, ticked);');
    expect(page).toContain('zip.download(chosen, periodLabel)');
    const hook = read('apps/web/src/features/finance-admin/receipts/useReceiptsZip.tsx');
    expect(hook).toMatch(/buildAccountantCsv\(rows as PaymentLogRow\[\]/);
  });
});

describe('the tab', () => {
  it('is a Finance top-row tab right after Payments received, on the release list', () => {
    const finance = navigationConfig.filter((i) => i.area === 'finance').map((i) => i.path);
    expect(finance.indexOf('/admin/finance/receipts')).toBe(finance.indexOf('/admin/finance/payments') + 1);
    expect(RELEASES.find((r) => r.id === 'receipts_page')).toBeDefined();
  });

  it('has its words in EN and HE', () => {
    type Items = Record<string, { title?: string; body?: string }>;
    for (const lang of [en, he]) {
      expect((lang.whats_new.items as Items).receipts_page?.title).toBeTruthy();
      expect(lang.finance.receipts_page.title).toBeTruthy();
    }
    expect(Object.keys(he.finance.receipts_page).filter((k) => !k.endsWith('_two')).sort()).toEqual(
      Object.keys(en.finance.receipts_page).sort(),
    );
  });
});
