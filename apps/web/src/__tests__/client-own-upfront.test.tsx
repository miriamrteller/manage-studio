/**
 * A family's own up-front price (owner, 21 Dec 2026: "she should somehow be getting 940
 * upfront"). Fixed price a month shows the up-front price worked out from it (₪190 × 5 less 5%,
 * rounded down = ₪900) and lets the studio change it; a changed amount is saved with the price.
 * Run: pnpm -C apps/web test client-own-upfront
 */
import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const rpc = vi.hoisted(() => vi.fn());
const from = vi.hoisted(() => vi.fn());

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (k: string, o?: Record<string, unknown>) => (o && 'amount' in o ? `${k}:${String(o.amount)}` : k),
    i18n: { language: 'en' },
  }),
}));
vi.mock('@/lib/supabase', () => ({ supabase: { rpc, from } }));
vi.mock('@/hooks/useTenant', () => ({ useTenant: () => ({ id: 't1', currency: 'ILS' }) }));
vi.mock('@/features/whats-new/useEarlyFeatures', () => ({ useIsReleased: () => () => true }));

import { ClientDiscountDialog } from '@/features/client-actions/ClientDiscountDialog';

const TERM = {
  plan: 'monthly',
  classCount: 16,
  perClassMinor: 5850,
  months: ['2026-12', '2027-01', '2027-02', '2027-03', '2027-04'],
  monthlyMinor: 19000,
  upfrontPct: 5,
  upfrontMinor: 90000,
  trialCreditMinor: 0,
  firstPaymentMinor: { monthly: 19000, upfront: 90000 },
};

function builder(rows: unknown) {
  const result = Promise.resolve({ data: rows, error: null });
  const b: Record<string, unknown> = {};
  for (const name of ['select', 'eq', 'in', 'or', 'not', 'order']) b[name] = () => b;
  b.maybeSingle = () => Promise.resolve({ data: { round_minor: 500 }, error: null });
  b.then = (ok: (v: unknown) => unknown, bad: (e: unknown) => unknown) => result.then(ok, bad);
  return b;
}

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open');
  };
});

beforeEach(() => {
  rpc.mockReset();
  from.mockReset();
  rpc.mockResolvedValue({ data: 1, error: null });
});

function open(own: { own_upfront_minor: number | null }) {
  from.mockImplementation((table: string) =>
    table === 'engagements'
      ? builder([{ person_id: 'p1', own_monthly_minor: 19000, own_price_note: 'Founding price', term_price: TERM, ...own }])
      : builder([]),
  );
  const client = new QueryClient();
  render(
    <QueryClientProvider client={client}>
      <ClientDiscountDialog clients={[{ personId: 'p1', name: 'Nechama', email: 'family@example.test' }]} onClose={() => {}} />
    </QueryClientProvider>,
  );
}

describe('Fixed price a month: paying the whole term up front', () => {
  it('starts from the worked-out ₪900, and saves ₪940 when the studio changes it', async () => {
    open({ own_upfront_minor: null });
    const upfront = (await screen.findByLabelText('client_actions.discount.upfront_label')) as HTMLInputElement;
    expect(upfront.value).toBe('900');
    fireEvent.change(upfront, { target: { value: '940' } });
    fireEvent.click(screen.getByRole('button', { name: 'client_actions.discount.save' }));
    await waitFor(() => expect(rpc).toHaveBeenCalled());
    expect(rpc).toHaveBeenCalledWith('set_own_monthly_price', {
      p_person_ids: ['p1'],
      p_monthly_minor: 19000,
      p_note: 'Founding price',
      p_upfront_minor: 94000,
    });
  });

  it('shows the up-front price on file, and leaving the worked-out amount keeps it worked out', async () => {
    open({ own_upfront_minor: 94000 });
    const upfront = (await screen.findByLabelText('client_actions.discount.upfront_label')) as HTMLInputElement;
    await waitFor(() => expect(upfront.value).toBe('940'));
    fireEvent.change(upfront, { target: { value: '900' } });
    fireEvent.click(screen.getByRole('button', { name: 'client_actions.discount.save' }));
    await waitFor(() => expect(rpc).toHaveBeenCalled());
    expect(rpc.mock.calls[0][1]).toMatchObject({ p_monthly_minor: 19000, p_upfront_minor: null });
  });
});
