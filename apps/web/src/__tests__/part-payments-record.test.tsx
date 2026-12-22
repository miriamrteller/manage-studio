// @vitest-environment jsdom
/**
 * Paid in parts (owner, 22 Dec 2026): after a part payment the student page keeps a Record
 * payment for what is left, until it is all paid, and every place that shows what is owed
 * refreshes at once. Fakes only.
 * Run: pnpm -C apps/web test part-payments-record.test.tsx
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ReactNode } from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { OwedItem } from '@shared/owed';

const { plan } = vi.hoisted(() => ({
  plan: { schedule: null as Record<string, unknown> | null },
}));
vi.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: vi.fn(),
    functions: { invoke: vi.fn() },
    from: (table: string) => {
      const chain: Record<string, unknown> = {};
      for (const m of ['select', 'eq', 'gte']) chain[m] = () => chain;
      chain.maybeSingle = async () => ({ data: table === 'billing_schedules' ? plan.schedule : null, error: null });
      chain.order = async () => ({ data: [], error: null });
      return chain;
    },
  },
}));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en-GB' } }),
}));
// The row itself (Record payment, reminders) has its own tests: here, only which rows show.
vi.mock('@/features/finance-admin/components/OwedItemRow', () => ({
  OwedItemRow: ({ item }: { item: OwedItem }) => <li data-testid="part-row">{item.key}</li>,
}));

import { MonthlyPlanSection } from '../features/finance/components/MonthlyPlanSection';
import { offlinePaymentQueryKeys } from '../features/students/lib/offlinePaymentCaches';
import { OWED_QUERY_KEY } from '../features/finance-admin/hooks/useOwed';
import { MONTHLY_PLAN_QUERY } from '../features/finance/lib/monthlyPlanQuery';
import { owedItemsFrom } from '@shared/owed';

afterEach(() => {
  cleanup();
  plan.schedule = null;
});

const wrap = (ui: ReactNode) =>
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);

const part = (period: string, leftMinor: number): OwedItem => ({
  key: `part:eng-1:${period}`,
  kind: 'month_part',
  personId: 'p-1',
  personName: 'Student',
  name: 'Class',
  forWhat: null,
  context: null,
  amountMinor: leftMinor,
  currency: 'ILS',
  since: '2026-12-01',
  dueDate: null,
  requestId: null,
  engagementId: 'eng-1',
  publicToken: null,
  proofSent: false,
  period,
  dueMinor: 10000,
  paidMinor: 10000 - leftMinor,
});

describe('what is left of a month paid in parts', () => {
  it('stays owed whatever state the enrolment is in, until it is all paid', () => {
    const balance = (status: string, left: number) => ({
      engagement_id: 'eng-1',
      period: '2026-12',
      due_minor: 10000,
      paid_minor: 10000 - left,
      left_minor: left,
      first_paid_at: '2026-12-22T09:00:00Z',
      engagement: { id: 'eng-1', person_id: 'p-1', status, person: { name: 'Student' }, offering: { name: 'Class', currency: 'ILS' } },
    });
    const base = {
      requests: [],
      engagements: [],
      engagementsWithRequests: new Set<string>(),
      photoOrderRequests: new Set<string>(),
      proofs: new Set<string>(),
      defaultCurrency: 'ILS',
    };
    // First part in: the place waits for a form (pending_waiver), and the rest is still owed.
    expect(owedItemsFrom({ ...base, balances: [balance('pending_waiver', 7500)] }).map((i) => i.amountMinor)).toEqual([7500]);
    // A second part: less left.
    expect(owedItemsFrom({ ...base, balances: [balance('active', 2500)] }).map((i) => i.amountMinor)).toEqual([2500]);
    // All paid: nothing owed.
    expect(owedItemsFrom({ ...base, balances: [balance('active', 0)] })).toEqual([]);
  });

  it('on a monthly plan, an earlier month gets its own Record payment line; the month due stays the plan’s', async () => {
    plan.schedule = { id: 's1', amount_minor: null, amount_note: null, next_billing_date: '2027-01-01', status: 'active' };
    wrap(
      <MonthlyPlanSection
        engagementId="eng-1"
        classPriceMinor={10000}
        currency="ILS"
        paymentProvider="offline"
        onRecorded={vi.fn()}
        partsLeft={[part('2026-12', 7500), part('2027-01', 5000)]}
      />,
    );
    // Once the plan has loaded, only the earlier month has its own line.
    await waitFor(() =>
      expect(screen.getAllByTestId('part-row').map((r) => r.textContent)).toEqual(['part:eng-1:2026-12']),
    );
    // The plan's own Record payment is still there.
    expect(screen.getByRole('button', { name: 'finance.record_payment.open' })).toBeTruthy();
  });

  it('the student page shows the rest of a part-paid month on the class, whatever its state', () => {
    const src = readFileSync(join(__dirname, '../features/students/components/StudentSlideOver.tsx'), 'utf8');
    expect(src).toContain("item.kind === 'month_part' && item.engagementId === engagement.id");
    expect(src).toContain('!onMonthlyPlan && partsLeft.length > 0');
    expect(src).toContain('partsLeft={partsLeft}');
    // "Term paid" is not said while part of the term is still to pay.
    expect(src).toContain("engagement.pay_plan === 'upfront' && partsLeft.length === 0");
  });

  it('recording a payment refreshes what is owed, the monthly plan and the list of things to pay', () => {
    const keys = offlinePaymentQueryKeys('t-1', 'p-1');
    expect(keys).toEqual(
      expect.arrayContaining([[OWED_QUERY_KEY], [MONTHLY_PLAN_QUERY], ['record-payment-open-items', 't-1', 'p-1']]),
    );
  });

  it('the server takes a part for an enrolment waiting for a form, even for the month its plan is on', () => {
    const src = readFileSync(join(__dirname, '../../../../supabase/functions/record-payment/index.ts'), 'utf8');
    expect(src).toContain('const planMonth = engagement.status === "active" && schedule && scheduleMonth === body.period;');
    expect(src).toContain('if (!planMonth && soFar.dueMinor !== null) {');
  });
});
