/**
 * Wrong-kind wording bug (24 Dec 2026): a client's "own price a month" works only on classes, but
 * was offered to every studio. It is offered with Classes ticked or open class enrolments, and
 * always while one is on file, so nothing saved disappears.
 * Run: pnpm -C apps/web test own-price-needs-classes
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

const modes = vi.hoisted(() => ({ classes: true, openEnrolments: false }));
vi.mock('@/hooks/useWorkModes', () => ({
  useWorkModes: () => ({ classes: modes.classes, projects: true, appointments: true, families: false }),
}));
vi.mock('@/hooks/useHasClassEnrolments', () => ({ useHasClassEnrolments: () => modes.openEnrolments }));

import { ClientDiscountDialog } from '@/features/client-actions/ClientDiscountDialog';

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
  modes.classes = true;
  modes.openEnrolments = false;
  rpc.mockReset();
  from.mockReset();
  rpc.mockResolvedValue({ data: 1, error: null });
});

function open(onFile: boolean) {
  from.mockImplementation((table: string) =>
    table === 'engagements' && onFile
      ? builder([{ person_id: 'p1', own_monthly_minor: 19000, own_price_note: null, own_upfront_minor: null, term_price: null }])
      : builder([]),
  );
  const client = new QueryClient();
  render(
    <QueryClientProvider client={client}>
      <ClientDiscountDialog clients={[{ personId: 'p1', name: 'Ivet', email: 'family@example.test' }]} onClose={() => {}} />
    </QueryClientProvider>,
  );
}

const fixedOption = () => screen.queryByRole('option', { name: /client_actions\.discount\.unit_fixed/ });

describe('Own price a month needs classes', () => {
  it('is offered with Classes ticked', async () => {
    open(false);
    await screen.findByRole('option', { name: /client_actions\.discount\.unit_fixed/ });
  });

  it('is not offered without classes', async () => {
    modes.classes = false;
    open(false);
    await screen.findByRole('option', { name: /settings\.class_discounts\.unit_percent/ });
    await waitFor(() => expect(from).toHaveBeenCalled());
    expect(fixedOption()).toBeNull();
  });

  it('is offered while class enrolments are still open', async () => {
    modes.classes = false;
    modes.openEnrolments = true;
    open(false);
    await screen.findByRole('option', { name: /client_actions\.discount\.unit_fixed/ });
  });

  it('stays for a client who already has one, so nothing saved disappears', async () => {
    modes.classes = false;
    open(true);
    await screen.findByRole('option', { name: /client_actions\.discount\.unit_fixed/ });
  });
});
