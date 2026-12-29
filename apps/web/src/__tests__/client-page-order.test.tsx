/**
 * The client's page in the order it is used (owner, 29 Dec 2026), for every kind of business:
 * contact details, what is coming up, the newest payment with its receipt, then the rest, older
 * things one press away. General words come first; "Shoots" is only the photographer skin's.
 * Run: pnpm -C apps/web test client-page-order.test.tsx
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, within } from '@testing-library/react';
import { StudentSlideOver } from '@/features/students/components/StudentSlideOver';
import { comingUp, placeSections, type ComingUpFacts } from '@/features/people/lib/comingUp';
import { newestPaymentFirst } from '@/features/people/lib/newestPayment';
import { RELEASES } from '@shared/releases';
import en from '@/i18n/en.json';
import he from '@/i18n/he.json';
import { renderInApp, setLanguage, setTenant } from './helpers/verticalHarness';
import type { FakeTenantKind } from './helpers/fakeTenantState';

vi.mock('@/hooks/useAuth', () => ({ useAuthSession: () => ({ session: { user: { id: 'user-1' } }, isLoading: false }) }));
vi.mock('@/hooks/useTenant', async () => (await import('./helpers/fakeTenantState')).tenantHookMock());
vi.mock('@/hooks/useLanguage', async () => (await import('./helpers/fakeTenantState')).languageHookMock());
vi.mock('@/lib/supabase', () => ({ supabase: { from: vi.fn(), rpc: vi.fn(), functions: { invoke: vi.fn() } } }));
vi.mock('@/features/whats-new/useEarlyFeatures', () => ({ useIsReleased: () => () => false }));
vi.mock('@/features/receipts/PaymentReceiptBox', () => ({
  PaymentReceiptBox: ({ paymentId }: { paymentId: string }) => <div>receipt-box:{paymentId}</div>,
}));
vi.mock('@/features/finance/components/RefundPaymentModal', () => ({
  RefundPaymentModal: () => <input aria-label="refund-amount" />,
}));

vi.mock('@/features/enrolment/components/AdminEnrolStudentModal', () => ({ AdminEnrolStudentModal: () => null }));

const DAY = 86_400_000;
const at = (days: number) => new Date(Date.now() + days * DAY).toISOString();
const PERSON = {
  id: '11111111-1111-4111-8111-111111111111', name: 'Dana Marlow', email: 'dana@example.com', status: 'active', account_id: 'acc-1',
  date_of_birth: '2015-05-01', emergency_contact_name: null, emergency_contact_phone: null,
};

const state = vi.hoisted(() => ({
  jobs: [] as unknown[],
  bookings: [] as unknown[],
  bookingsFail: false,
  detail: {} as Record<string, unknown>,
}));
vi.mock('@/features/students/hooks/useStudentDetail', () => ({ useStudentDetail: () => state.detail }));
vi.mock('@/features/jobs/hooks/useJobs', () => ({
  useJobs: (o?: { enabled?: boolean }) => ({ jobs: o?.enabled === false ? [] : state.jobs, isLoading: false, error: null }),
}));
vi.mock('@/features/scheduling/appointmentsService', () => ({
  AppointmentsService: { list: async () => { if (state.bookingsFail) throw new Error('down'); return state.bookings; } },
}));
vi.mock('@/features/finance-admin/hooks/useOwed', () => ({ useOwed: () => ({ items: [], clients: [], isLoading: false }) }));
vi.mock('@/lib/db', () => {
  const chain: Record<string, unknown> = {};
  for (const m of ['in', 'eq', 'select', 'order', 'limit', 'range']) chain[m] = () => chain;
  chain.maybeSingle = async () => ({ data: null, error: null });
  chain.then = (resolve: (v: unknown) => unknown) => resolve({ data: [], error: null });
  return { TenantDB: { selectFor: () => chain } };
});

const project = (id: string, days: number | null, status = 'booked') => ({
  engagement_id: id, person_id: PERSON.id, package_name: `Work ${id}`, job_status: status, booked_starts_at: days === null ? null : at(days),
  gallery_url: null, gallery_released_at: null, waiver_evidence_id: null, currency: 'ILS',
});
const booking = (id: string, days: number, status = 'active') => ({ id, status, booked_starts_at: at(days), offering_name: `Visit ${id}` });
const payment = (id: string, days: number | null, extra: Record<string, unknown> = {}) => ({
  id, engagement_id: null, charge_type: 'initial', status: 'succeeded', total_amount_minor: 10_000, refund_amount_minor: 0,
  currency: 'ILS', provider: 'manual', payment_method: 'cash', paid_at: days === null ? null : at(days), description: `Pay ${id}`, ...extra,
});

function show(kind: FakeTenantKind, extra: Record<string, unknown> = {}) {
  setTenant(kind, extra);
  return renderInApp(<StudentSlideOver personId={PERSON.id} onClose={() => {}} variant="page" />, { path: '/admin/people' });
}
const profile = (p: Record<string, unknown>) => ({ profile: { paymentFlow: 'recurring', teachesClasses: false, familyAccounts: false, clientBooking: false, ...p } });
/** The headings in the order they are on the page. */
const headings = () => screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent);

beforeEach(async () => {
  state.jobs = [];
  state.bookings = [];
  state.bookingsFail = false;
  state.detail = {
    person: PERSON, family: { id: 'acc-1' }, guardian: null, members: [],
    contactPrefs: { preferred_channel: 'email', email_opted_in: true, whatsapp_number: '+972525550142' },
    enrolments: [], engagementRecords: [], offerings: [], payments: [payment('new', -1), payment('old', -30)], importedIncome: [], isLoading: false, error: null,
  };
  await setLanguage('en');
});

describe('the order fits every kind of business', () => {
  it('photographer: the upcoming shoot, then payments; "Shoots" and past shoots in their words', async () => {
    state.jobs = [project('past', -40, 'delivered'), project('next', 10)];
    show('photographer');
    expect(await screen.findByRole('link', { name: 'Work next' })).toBeInTheDocument();
    expect(headings().slice(0, 3)).toEqual(['Shoots', 'Payments and receipts', 'Bookings']);
    expect(screen.queryByRole('link', { name: 'Work past' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Show 1 past shoot' }));
    expect(screen.getByRole('link', { name: 'Work past' })).toBeInTheDocument();
  });

  it('a general business with projects: the general words, never a photographer’s', async () => {
    state.jobs = [project('past', -40, 'shot'), project('next', 10), project('older', -80, 'editing')];
    const { container } = show('generic', profile({ paymentFlow: 'project' }));
    expect(await screen.findByRole('link', { name: 'Work next' })).toBeInTheDocument();
    expect(headings().slice(0, 2)).toEqual(['Projects', 'Payments and receipts']);
    fireEvent.click(screen.getByRole('button', { name: 'Show 2 past projects' }));
    fireEvent.click(screen.getByRole('button', { name: 'All details' }));
    expect(screen.getByRole('heading', { name: 'Client details' })).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/shoot|\bshot\b|gallery|student|enrol/i);
  });

  it('a beauty room (projects and bookings on): bookings lead, an empty Projects waits below', async () => {
    state.bookings = [booking('past', -20), booking('next', 3), booking('later', 9)];
    const { container } = show('beautician', profile({ paymentFlow: 'project', clientBooking: true }));
    expect(await screen.findByText('Visit next')).toBeInTheDocument();
    expect(headings().slice(0, 3)).toEqual(['Bookings', 'Payments and receipts', 'Projects']);
    expect(screen.queryByText('Visit later')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Show all 3 bookings' }));
    expect(screen.getByText('Visit past')).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/shoot|student|enrol|class/i);
  });

  it('a dance studio: the class now, the parent’s phone and email, and past classes one press away', async () => {
    state.detail = {
      ...state.detail,
      guardian: { id: 'p-9', name: 'Noa Marlow', email: 'noa@example.com', emergency_contact_phone: '052-555-0177' },
      engagementRecords: [
        { id: 'e1', offering_id: 'o1', status: 'active', age_override_at: null },
        { id: 'e2', offering_id: 'o2', status: 'withdrawn', age_override_at: null },
      ],
      offerings: [
        { id: 'o1', name: 'Primary', offering_type: 'class', price_minor: 100, currency: 'ILS', billing_mode: 'one_off' },
        { id: 'o2', name: 'Mini', offering_type: 'class', price_minor: 100, currency: 'ILS', billing_mode: 'one_off' },
      ],
      enrolments: [{ id: 'e1', className: 'Primary' }, { id: 'e2', className: 'Mini' }],
    };
    show('dance');
    expect(await screen.findByText('Primary')).toBeInTheDocument();
    expect(headings().slice(0, 2)).toEqual(['Enrolments', 'Payments and receipts']);
    const contact = screen.getByTestId('client-contact');
    expect(contact).toHaveTextContent('Noa Marlow');
    expect(within(contact).getByRole('link', { name: '052-555-0177' })).toHaveAttribute('href', 'tel:0525550177');
    expect(within(contact).getByRole('link', { name: 'noa@example.com' })).toHaveAttribute('href', 'mailto:noa@example.com');
    expect(screen.queryByText('Mini')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Show 1 past class' }));
    expect(screen.getByText('Mini')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'All details' }));
    expect(screen.getByRole('heading', { name: 'Student details' })).toBeInTheDocument();
  });

  it('with nothing yet, the studio’s first way of working stays on top with its button', async () => {
    state.detail = { ...state.detail, payments: [] };
    show('generic', profile({ paymentFlow: 'both', teachesClasses: true, clientBooking: true }));
    expect(await screen.findByRole('button', { name: 'New project' })).toBeInTheDocument();
    expect(headings().slice(0, 4)).toEqual(['Projects', 'Payments and receipts', 'Enrolments', 'Bookings']);
    expect(screen.getByText('No payments yet.')).toBeInTheDocument();
  });

  it('Hebrew: general words, and the photographer’s only on that skin', async () => {
    await setLanguage('he');
    state.jobs = [project('a', -4, 'shot'), project('b', -9, 'editing'), project('c', 5)];
    const general = show('generic', profile({ paymentFlow: 'project' }));
    expect(await screen.findByRole('heading', { name: 'פרויקטים' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'הצגת 2 פרויקטים קודמים' }));
    fireEvent.click(screen.getByRole('button', { name: 'כל הפרטים' }));
    expect(general.container.textContent).not.toMatch(/צילום|צילומים|צולם|תלמיד|רישומים/);
    general.unmount();
    show('photographer');
    expect(await screen.findByRole('button', { name: 'הצגת 2 צילומים קודמים' })).toBeInTheDocument();
  });

  it('bookings that can’t be read say so, never "No bookings yet"', async () => {
    state.bookingsFail = true;
    show('beautician');
    expect(await screen.findByRole('alert')).toHaveTextContent("couldn't load");
    expect(screen.queryByText('No bookings yet.')).toBeNull();
  });
});

describe('payments near the top', () => {
  it('only the newest payment shows, with its receipt; the rest open and keep what was typed', async () => {
    show('beautician');
    expect(await screen.findByText('receipt-box:new')).toBeInTheDocument();
    expect(screen.queryByText('receipt-box:old')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Show all 2 payments' }));
    const old = screen.getByText('receipt-box:old').closest('li') as HTMLElement;
    fireEvent.click(within(old).getByRole('button', { name: 'Refund' }));
    fireEvent.change(screen.getByLabelText('refund-amount'), { target: { value: '50' } });
    fireEvent.click(screen.getByRole('button', { name: 'Show less' }));
    fireEvent.click(screen.getByRole('button', { name: 'Show all 2 payments' }));
    expect(screen.getByLabelText('refund-amount')).toHaveValue('50');
  });

  it('a payment still waiting, a failed one or a refund never takes the top from money that came in', () => {
    const rows = [
      { id: 'pending', date: null, paidIn: false },
      { id: 'refund', date: '2026-12-28', paidIn: false },
      { id: 'paid', date: '2026-12-20', paidIn: true },
      { id: 'sheet', date: '2026-01-02', paidIn: true },
    ];
    expect(newestPaymentFirst(rows).map((r) => r.id)).toEqual(['paid', 'refund', 'sheet', 'pending']);
  });
});

describe('what is coming up (comingUp, placeSections)', () => {
  type Item = { id: string; at: string | null; status?: string };
  const facts: ComingUpFacts<Item> = { startsAt: (i) => i.at, over: (i) => i.status === 'done', cancelled: (i) => i.status === 'cancelled' };
  const now = new Date('2026-12-29T18:00:00Z');
  const run = (items: Item[]) => {
    const r = comingUp(items, facts, now);
    return { first: r.first?.id ?? null, ahead: r.ahead, rest: r.rest.map((i) => i.id), restIsPast: r.restIsPast };
  };

  it('the soonest ahead first, then the past newest first', () => {
    expect(run([
      { id: 'p1', at: '2026-10-01T08:00:00Z' }, { id: 'n2', at: '2027-02-01T08:00:00Z' },
      { id: 'n1', at: '2027-01-05T08:00:00Z' }, { id: 'p2', at: '2026-11-01T08:00:00Z' },
    ])).toEqual({ first: 'n1', ahead: true, rest: ['n2', 'p2', 'p1'], restIsPast: false });
  });
  it('something earlier today is still today’s', () => {
    expect(run([{ id: 'today', at: '2026-12-29T07:00:00Z' }])).toMatchObject({ first: 'today', ahead: true });
  });
  it('no date yet counts as ahead, after the dated ones; finished or cancelled never does', () => {
    expect(run([{ id: 'none', at: null }, { id: 'dated', at: '2027-01-05T08:00:00Z' }])).toMatchObject({ first: 'dated', rest: ['none'] });
    expect(run([{ id: 'x', at: '2027-01-05T08:00:00Z', status: 'cancelled' }, { id: 'd', at: null, status: 'done' }]))
      .toMatchObject({ first: 'd', ahead: false, restIsPast: true });
  });
  it('nothing at all', () => expect(run([])).toEqual({ first: null, ahead: false, rest: [], restIsPast: true }));
  it('ahead leads, empty waits below, and with nothing the first stays on top', () => {
    const s = (id: string, ahead: boolean, filled: boolean) => ({ id, ahead, filled });
    const ids = (r: { top: { id: string }[]; below: { id: string }[] }) => [r.top.map((x) => x.id), r.below.map((x) => x.id)];
    expect(ids(placeSections([s('projects', false, true), s('classes', false, false), s('bookings', true, true)]))).toEqual([['bookings', 'projects'], ['classes']]);
    expect(ids(placeSections([s('projects', false, false), s('bookings', false, false)]))).toEqual([['projects'], ['bookings']]);
  });
});

describe('general words first (owner, 29 Dec 2026)', () => {
  // The words every studio gets before its skin's own: no photographer's words in projects or on the
  // client's page. Texts about photo galleries and the photo shop say what they are.
  const PHOTO_WORDS = /\b(shoots?|shot|photographers?)\b|צילום|צילומי|צולם|צלמ/i;
  const strings = (node: unknown, path: string): string[] =>
    // Consent to being photographed is every business's.
    path.endsWith('photo_consent_label') ? [] : typeof node === 'string' ? (PHOTO_WORDS.test(node) ? [`${path}: ${node}`] : [])
      : Object.entries((node ?? {}) as Record<string, unknown>).flatMap(([k, v]) => strings(v, `${path}.${k}`));
  it.each([['en', en], ['he', he]] as const)('%s', (_l, all) => {
    const { people, students, jobs } = (all as unknown as { pages: Record<string, Record<string, unknown>> }).pages;
    const { photo_shop: _shop, ...projects } = jobs;
    expect([...strings(people, 'people'), ...strings(students, 'students'), ...strings(projects, 'jobs')]).toEqual([]);
  });
  it('the page and the receipts are on for every studio at once', () => {
    for (const id of ['client_page_order', 'receipt_send_later']) expect(RELEASES.find((r) => r.id === id)?.gated).toBe(false);
  });
});
