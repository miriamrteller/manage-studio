/**
 * Bug (24 Dec 2026): the studio's "new document" email said "Tax invoice" when Takbull had
 * issued a receipt, and showed the payment id, the raw provider name, "School: <subdomain>",
 * "No public invoice URL was stored" and the old product name. Permanent test: keep it.
 */
import { describe, it, expect } from 'vitest';
import {
  renderAdminDocumentEmail,
  type AdminDocumentEmailInput,
} from '../../../../supabase/functions/_shared/payments/send-payment-document-admin-email';
import { paymentDocumentWord } from '../../../../supabase/functions/_shared/payments/document-word';

const base: AdminDocumentEmailInput = {
  language: 'en',
  clientName: 'Client One',
  what: 'Test class',
  amount: '₪1.00',
  docNumber: '60000',
  docWord: 'receipt',
  docUrl: '',
  paymentUrl: 'https://studio.example.test/admin/people/p1',
  buttonColor: '#76335a',
};

describe('the studio email names the document actually issued', () => {
  it('a receipt is called a receipt, never a tax invoice (EN and HE)', () => {
    const en = renderAdminDocumentEmail(base);
    expect(en.html).toContain('Receipt number: 60000');
    expect(`${en.subject} ${en.html}`.toLowerCase()).not.toContain('tax invoice');
    const he = renderAdminDocumentEmail({ ...base, language: 'he' });
    expect(he.html).toContain('מספר קבלה: 60000');
    expect(he.html).not.toContain('חשבונית');
    expect(he.html).toContain('dir="rtl"');
  });

  it('the stored type wins over the studio setting; unknown gets the neutral word', () => {
    const takbullReceipts = { invoicing_provider: 'takbull', takbull_document_type: 400 };
    expect(paymentDocumentWord('receipt', takbullReceipts)).toBe('receipt');
    expect(paymentDocumentWord('tax_invoice_receipt', takbullReceipts)).toBe('invoice_receipt');
    expect(paymentDocumentWord('credit_note', takbullReceipts)).toBe('document');
    expect(paymentDocumentWord(null, takbullReceipts)).toBe('receipt');
    expect(paymentDocumentWord(null, { invoicing_provider: 'icount' })).toBe('document');
    expect(renderAdminDocumentEmail({ ...base, docWord: 'document' }).html).toContain('Document number: 60000');
  });

  it('says who paid, how much and what for, with a button to the payment', () => {
    const { subject, html } = renderAdminDocumentEmail(base);
    expect(subject).toBe('Payment received: ₪1.00 from Client One');
    expect(html).toContain("You've received ₪1.00 from Client One for Test class.");
    expect(html).toContain('href="https://studio.example.test/admin/people/p1"');
    expect(html).toContain('See the payment');
  });

  it('shows nothing internal', () => {
    for (const language of ['en', 'he'] as const) {
      const { subject, html } = renderAdminDocumentEmail({ ...base, language, clientName: '', what: '' });
      const all = `${subject} ${html}`;
      for (const word of ['Manage Studio', 'Payment ID', 'Provider', 'takbull', 'School', 'URL', 'stored']) {
        expect(all).not.toContain(word);
      }
    }
  });

  it('links the document itself only when the provider gave a link', () => {
    expect(renderAdminDocumentEmail(base).html).not.toContain('Open the receipt');
    expect(renderAdminDocumentEmail({ ...base, docUrl: 'https://docs.example.test/r/1' }).html)
      .toContain('<a href="https://docs.example.test/r/1">Open the receipt</a>');
  });
});

describe('the "no document yet" studio email (same bug, found in the sweep)', () => {
  it('is polite, names the document the studio issues, and shows nothing internal', async () => {
    const { renderMissingDocumentEmail } = await import('../../../../supabase/functions/_shared/payments/check-missing-documents');
    const input = { ...base, docWord: 'receipt' as const };
    const en = renderMissingDocumentEmail(input);
    expect(en.subject).toBe('This payment has no receipt yet');
    expect(en.html).toContain('Could you have a look?');
    expect(en.html).toContain('See the payment');
    const he = renderMissingDocumentEmail({ ...input, language: 'he' });
    expect(he.subject).toBe('עדיין אין קבלה לתשלום הזה');
    for (const r of [en, he]) {
      const all = `${r.subject} ${r.html}`;
      for (const word of ['Action required', 'tax invoice', 'Payment ID', 'Engagement ID', 'Provider', 'School', 'Manage Studio']) {
        expect(all).not.toContain(word);
      }
    }
  });
});
