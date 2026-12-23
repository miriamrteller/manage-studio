import { describe, it, expect } from 'vitest';
import { parseReceiptReading, receiptReadingJsonSchema, receiptReadingSystemPrompt } from '@shared/receiptReading';
import { fitWithin } from '@/features/finance-admin/lib/receiptPhoto';

const options = { categoryIds: ['cat-1', 'cat-2'], today: '2026-12-23' };
const good = {
  is_receipt: true,
  date: '2026-12-21',
  supplier_name: '  Office   Plus Ltd ',
  supplier_tax_id: '51-000000-0',
  total: 248,
  vat: 37.83,
  description: 'Printer paper and ink',
  category_id: 'cat-2',
};

describe('parseReceiptReading', () => {
  it('turns a good reading into form values (minor units, digits only)', () => {
    expect(parseReceiptReading(good, options)).toEqual({
      expenseDate: '2026-12-21',
      supplierName: 'Office Plus Ltd',
      supplierTaxId: '510000000',
      totalMinor: 24800,
      vatMinor: 3783,
      description: 'Printer paper and ink',
      categoryId: 'cat-2',
    });
  });

  it('returns null when it is not a receipt or nothing was read', () => {
    expect(parseReceiptReading({ ...good, is_receipt: false }, options)).toBeNull();
    expect(parseReceiptReading(null, options)).toBeNull();
    expect(
      parseReceiptReading(
        { is_receipt: true, date: null, supplier_name: null, supplier_tax_id: null, total: null, vat: null, description: null, category_id: null },
        options,
      ),
    ).toBeNull();
  });

  it('never keeps a VAT that is the whole amount or more, or without a total', () => {
    expect(parseReceiptReading({ ...good, vat: 248 }, options)?.vatMinor).toBeNull();
    expect(parseReceiptReading({ ...good, total: null }, options)?.vatMinor).toBeNull();
  });

  it('drops a future or impossible date, an unknown category and a short tax number', () => {
    const r = parseReceiptReading({ ...good, date: '2026-12-24', category_id: 'other', supplier_tax_id: '12' }, options);
    expect(r?.expenseDate).toBeNull();
    expect(r?.categoryId).toBeNull();
    expect(r?.supplierTaxId).toBeNull();
    expect(parseReceiptReading({ ...good, date: '2026-02-30' }, options)?.expenseDate).toBeNull();
  });
});

describe('receipt reading prompt and schema', () => {
  it('limits the category to the studio ids or null', () => {
    const schema = receiptReadingJsonSchema(['cat-1']) as { properties: Record<string, { enum?: unknown[] }> };
    expect(schema.properties.category_id.enum).toEqual(['cat-1', null]);
  });
  it('tells the model never to work out VAT', () => {
    expect(receiptReadingSystemPrompt('en', [{ id: 'cat-1', name: 'Rent' }])).toMatch(/Never work it out/);
  });
});

describe('fitWithin', () => {
  it('shrinks the longest side to 2000px and never enlarges', () => {
    expect(fitWithin(4000, 3000)).toEqual({ width: 2000, height: 1500 });
    expect(fitWithin(800, 600)).toEqual({ width: 800, height: 600 });
  });
});
