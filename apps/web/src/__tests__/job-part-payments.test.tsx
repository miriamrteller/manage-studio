// @vitest-environment jsdom
/**
 * Part of a payment due (project deposit or balance, a booking's balance, a class card, a shop
 * order), owner 22 Dec 2026: the request is paid for what came in and the rest stays owed as a
 * new payment due. The SQL side is tested in supabase/tests/job-part-payments. Fakes only.
 * Run: pnpm -C apps/web test job-part-payments.test.tsx
 */
import type { ComponentProps } from 'react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it, expect, vi, afterEach, beforeAll } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import { isPartOfRequest } from '@shared/jobPaymentRequestState';
import { owedItemsFrom } from '@shared/owed';

// "Email to client" and "Email to me" are tested in receipt-email-boxes.test.tsx; here the form as before.
vi.mock('@/features/receipts/receiptEmails', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/features/receipts/receiptEmails')>()),
  useRecordedPaymentEmails: () => ({ shown: false, value: true, set: () => {}, client: null, toSend: undefined, settle: async () => undefined }),
}));
vi.mock('@/features/finance/hooks/useManualPaymentMethods', () => ({
  useManualPaymentMethods: () => ['cash', 'bank_transfer'],
}));
vi.mock('@/hooks/useTenant', () => ({ useTenant: () => ({ id: 't1', invoicing_provider: 'ypay' }) }));
vi.mock('@/features/whats-new/useEarlyFeatures', () => ({ useIsReleased: () => () => true }));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }),
}));

import { ManualPaymentDialog } from '../features/jobs/components/ManualPaymentDialog';
import { afterPartKey } from '../features/finance/lib/afterPart';
import { openItemsFrom } from '../features/finance/hooks/usePayableItems';

afterEach(cleanup);
beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); };
  HTMLDialogElement.prototype.close = function () { this.removeAttribute('open'); };
});

const request = (extra: Record<string, unknown> = {}) =>
  ({ id: 'jpr-1', label: 'Deposit', amount_minor: 100000, currency: 'ILS', payment_id: null, ...extra }) as never;

const dialog = (onMarkPaid: ComponentProps<typeof ManualPaymentDialog>['onMarkPaid'], extra?: Record<string, unknown>) =>
  render(
    <ManualPaymentDialog
      action={{ kind: 'mark_paid', request: request(extra) }}
      language="en"
      isSubmitting={false}
      onClose={vi.fn()}
      onMarkPaid={onMarkPaid}
      onRefund={vi.fn()}
    />,
  );

describe('what counts as a part', () => {
  it('is more than nothing and less than the payment due', () => {
    expect(isPartOfRequest(60000, 100000)).toBe(true);
    expect(isPartOfRequest(100000, 100000)).toBe(false);
    expect(isPartOfRequest(120000, 100000)).toBe(false);
    expect(isPartOfRequest(undefined, 100000)).toBe(false);
    expect(isPartOfRequest(0, 100000)).toBe(false);
  });
});

describe('project and booking payments: All of it / Part of it', () => {
  it('All of it records the payment due as before', async () => {
    const onMarkPaid = vi.fn().mockResolvedValue(undefined);
    dialog(onMarkPaid);
    fireEvent.click(screen.getByRole('button', { name: 'pages.jobs.payments.manual.confirmPaid' }));
    await waitFor(() => expect(onMarkPaid).toHaveBeenCalledWith('jpr-1', 'bank_transfer', undefined, true));
  });

  it('Part of it sends what was paid', async () => {
    const onMarkPaid = vi.fn().mockResolvedValue(undefined);
    dialog(onMarkPaid);
    fireEvent.click(screen.getByRole('radio', { name: 'finance.record_payment.choice.part' }));
    fireEvent.change(screen.getByLabelText(/finance.record_payment.choice.amount/), { target: { value: '600' } });
    fireEvent.click(screen.getByRole('button', { name: 'pages.jobs.payments.manual.confirmPaid' }));
    await waitFor(() => expect(onMarkPaid).toHaveBeenCalledWith('jpr-1', 'bank_transfer', undefined, true, 60000));
  });

  it('a class card says what the customer gets after part of it', () => {
    dialog(vi.fn(), { class_card_id: 'card-1' });
    fireEvent.click(screen.getByRole('radio', { name: 'finance.record_payment.choice.part' }));
    expect(screen.getByText('finance.record_payment.choice.gets_class_card')).toBeTruthy();
  });

  it('says what a class card or shop order gives after a part, and nothing for other payments', () => {
    expect(afterPartKey({ classCard: true })).toBe('finance.record_payment.choice.gets_class_card');
    expect(afterPartKey({ forWhat: 'shop_order' })).toBe('finance.record_payment.choice.gets_shop_order');
    expect(afterPartKey({})).toBeNull();
  });
});

describe('the rest stays owed and is named as the rest', () => {
  it('Owed to you and Record a payment mark it as the rest', () => {
    const items = owedItemsFrom({
      requests: [
        {
          id: 'r2',
          label: 'Deposit',
          amount_minor: 40000,
          currency: 'ILS',
          status: 'pending',
          due_date: null,
          sent_at: null,
          created_at: '2026-12-22T10:00:00Z',
          public_token: 't',
          class_card_id: null,
          shop_order_id: null,
          rest_of_request_id: 'r1',
          engagement: { id: 'e1', person_id: 'p1', person: { name: 'Client' }, offering: { name: 'Package' } },
        },
      ],
      engagements: [],
      engagementsWithRequests: new Set(),
      photoOrderRequests: new Set(),
      proofs: new Set(),
      defaultCurrency: 'ILS',
    });
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ amountMinor: 40000, restOf: true });

    const open = openItemsFrom([], [
      { id: 'r2', label: 'Deposit', amount_minor: 40000, status: 'pending', rest_of_request_id: 'r1', class_card_id: null, shop_order_id: 's1' },
    ]);
    expect(open[0]).toMatchObject({ kind: 'job', restOf: true, forWhat: 'shop_order' });
  });

  it('record-job-payment splits a part in one database call', () => {
    const src = readFileSync(join(__dirname, '../../../../supabase/functions/record-job-payment/index.ts'), 'utf8');
    expect(src).toContain('isPartOfRequest(body.amount_minor, request.amount_minor)');
    expect(src).toContain('service.rpc("record_job_request_part"');
  });
});
