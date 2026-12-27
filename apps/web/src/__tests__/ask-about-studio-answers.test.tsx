// @vitest-environment jsdom
/**
 * "Ask OpalSwift about your studio": the app writes each answer from the studio's records,
 * with the same hooks as the pages it links to. Money comes from Owed to you's own rule.
 */
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import type { OwedClient } from '@shared/owed';
import { studioDate } from '@shared/studioTime';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (k: string, o?: Record<string, unknown>) => (o ? `${k}${JSON.stringify(o)}` : k),
    i18n: { language: 'en' },
  }),
}));
vi.mock('@/hooks/useTenant', () => ({ useTenant: () => ({ id: 't1', currency: 'ILS' }) }));
const PEOPLE: Record<string, { id: string; name: string; email: string | null; phone: string | null }> = {
  p1: { id: 'p1', name: 'Maya Thornby', email: 'maya@example.test', phone: null },
  p2: { id: 'p2', name: 'Maya Pemberly', email: null, phone: '050-0000000' },
};
let owedClients: OwedClient[] = [];
vi.mock('@/features/finance-admin/hooks/useOwed', () => ({
  useOwed: (o: { personId?: string } = {}) => ({
    clients: o.personId ? owedClients.filter((c) => c.personId === o.personId) : owedClients,
    isLoading: false,
    error: null,
  }),
}));
vi.mock('@/features/finance-admin/hooks/useFinanceSummary', () => ({
  useFinanceSummary: () => ({ summary: { net_revenue_minor: 120000, payment_count: 3 }, isLoading: false, error: null }),
}));
vi.mock('@/features/ask-payment/AskForPaymentDialog', () => ({
  AskForPaymentDialog: ({ person }: { person: { name: string } }) => <output data-testid="ask">{person.name}</output>,
}));
const CLASSES = [
  { id: 'c1', name: 'Ballet', day_of_week: 2, start_time: '17:00' },
  { id: 'c2', name: 'Ballet', day_of_week: 4, start_time: '17:00' },
];
// Today in the studio's calendar (11:00 Israel time), and a booking next week for "next booking".
const today = `${studioDate()}T09:00:00Z`;
const nextWeek = new Date(Date.now() + 7 * 86400_000).toISOString();
const BOOKINGS = [
  { id: 'b1', status: 'active', booked_starts_at: today, booked_ends_at: today, person_id: 'p1', client_name: 'Maya Thornby', offering_name: 'Mini session', cancellation_reason: null },
  { id: 'b2', status: 'cancelled', booked_starts_at: today, booked_ends_at: today, person_id: 'p2', client_name: 'Maya Pemberly', offering_name: 'Mini session', cancellation_reason: 'no_show' },
  { id: 'b3', status: 'active', booked_starts_at: nextWeek, booked_ends_at: nextWeek, person_id: 'p1', client_name: 'Maya Thornby', offering_name: 'Mini session', cancellation_reason: null },
];
vi.mock('@/features/assistant/askAboutStudio', () => ({
  usePeopleBasics: (ids: string[]) => ({ data: ids.map((id) => PEOPLE[id]), isError: false }),
  useLastPayment: () => ({ data: { amountMinor: 35000, currency: 'ILS', paidAt: '2026-12-03T10:00:00Z' }, isLoading: false, isError: false }),
  incomeRange: () => ({ startDate: '2026-12-01', endDate: '2026-12-31' }),
  useStudioClassList: () => ({ data: CLASSES, isError: false }),
  useClassRegisterOn: () => ({
    data: {
      runs: true,
      students: [
        { person_id: 'p1', name: 'Maya Thornby', enrolled: true, attended: true },
        { person_id: 'p2', name: 'Maya Pemberly', enrolled: true, attended: false },
        { person_id: 'p3', name: 'Left', enrolled: false, attended: true },
      ],
    },
    isError: false,
  }),
  usePersonCards: () => ({
    data: [
      { id: 'k1', name: '10 classes', class_count: 10, classes_left: 3, status: 'active', valid_until: '2027-02-01' },
      { id: 'k2', name: 'Old card', class_count: 5, classes_left: 0, status: 'used_up', valid_until: null },
    ],
    isError: false,
  }),
  useBookingRows: () => ({ data: BOOKINGS, isError: false }),
  useLookupDay: () => (iso: string) => iso.slice(0, 10),
}));
vi.mock('@/features/attendance/service', () => ({ lastSessionDate: () => '2026-12-22' }));
vi.mock('@/features/students/hooks/useStudentDetail', () => ({
  useStudentDetail: () => ({
    isLoading: false,
    error: null,
    person: { id: 'p1', name: 'Maya Thornby' },
    guardian: { id: 'g1', name: 'Dana Thornby' },
    offerings: [
      { id: 'c1', offering_type: 'class' },
      { id: 'a1', offering_type: 'appointment' },
    ],
    enrolments: [
      { id: 'e1', offering_id: 'c1', status: 'pending_waiver', className: 'Ballet' },
      { id: 'e2', offering_id: 'a1', status: 'active', className: 'Mini session' },
    ],
  }),
}));
vi.mock('@/features/jobs/hooks/useJobs', () => ({
  useJobs: () => ({
    isLoading: false,
    error: null,
    jobs: [
      { engagement_id: 'j1', person_id: 'p1', job_status: 'booked', package_name: 'Family shoot', booked_starts_at: '2026-12-20T09:00:00Z', gallery_released_at: null },
      { engagement_id: 'j2', person_id: 'p2', job_status: 'booked', package_name: 'Other', booked_starts_at: null, gallery_released_at: null },
    ],
  }),
}));
vi.mock('@/features/jobs/hooks/useSendShootGallery', () => ({ useGalleryLastSent: () => new Map([['j1', '2026-12-21T09:00:00Z']]) }));
vi.mock('@/features/jobs/components/JobStatusBadge', () => ({ JobStatusBadge: ({ status }: { status: string }) => <span>{status}</span> }));
vi.mock('@/features/quotes/hooks/useQuotes', () => ({
  useQuoteList: () => ({
    isError: false,
    data: [
      { id: 'q1', status: 'sent', client_name: 'Maya Thornby', title: null, total_minor: 120000, currency: 'ILS', sent_at: '2026-12-10T09:00:00Z' },
      { id: 'q2', status: 'accepted', client_name: 'Maya Pemberly', title: null, total_minor: 90000, currency: 'ILS', sent_at: '2026-12-01T09:00:00Z' },
    ],
  }),
}));

import { LookupAnswer } from '@/features/assistant/LookupAnswer';

const client = (personId: string, totalMinor: number): OwedClient => ({
  personId,
  personName: PEOPLE[personId].name,
  totalMinor,
  currency: 'ILS',
  since: '2026-12-01',
  items: [
    {
      key: `job:${personId}`, kind: 'request', personId, personName: PEOPLE[personId].name, name: 'December classes',
      forWhat: 'other', context: null, amountMinor: totalMinor, currency: 'ILS', since: '2026-12-01', dueDate: null,
      requestId: 'r1', engagementId: 'e1', publicToken: null, proofSent: false,
    },
  ],
});

const show = (lookup: Parameters<typeof LookupAnswer>[0]['lookup'], refs: Parameters<typeof LookupAnswer>[0]['refs'] = []) =>
  render(
    <MemoryRouter>
      <LookupAnswer lookup={lookup} refs={refs} onLeave={() => {}} />
    </MemoryRouter>,
  );

describe('LookupAnswer', () => {
  it('not paid: the exact amount from Owed to you, a link to the client and Ask for a payment', () => {
    owedClients = [client('p1', 35000)];
    show({ kind: 'person_money', person: 1, period: 'this_month' }, [{ n: 1, typed: 'Maya Thornby', ids: ['p1'] }]);
    expect(screen.getByText(/assistant\.studio\.money_owes/).textContent).toContain('₪350');
    expect(screen.getByRole('link').getAttribute('href')).toBe('/admin/people/p1');
    fireEvent.click(screen.getByRole('button', { name: 'ask_payment.button' }));
    expect(screen.getByTestId('ask').textContent).toBe('Maya Thornby');
  });

  it('paid: nothing owed, and the last payment', () => {
    owedClients = [];
    show({ kind: 'person_money', person: 1, period: 'this_month' }, [{ n: 1, typed: 'Maya Thornby', ids: ['p1'] }]);
    expect(screen.getByText(/assistant\.studio\.money_paid/).textContent).toContain('₪350');
    expect(screen.queryByRole('button', { name: 'ask_payment.button' })).toBeNull();
  });

  it('two people match: asks politely which one, then answers for that one', () => {
    owedClients = [client('p2', 10000)];
    show({ kind: 'person_money', person: 1, period: 'this_month' }, [{ n: 1, typed: 'Maya', ids: ['p1', 'p2'] }]);
    expect(screen.getByText(/assistant\.studio\.which/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Maya Pemberly/ }));
    expect(screen.getByText(/assistant\.studio\.money_owes/).textContent).toContain('₪100');
  });

  it('no one recognised: asks who they meant, never guesses', () => {
    show({ kind: 'contact', person: null, period: 'this_month' });
    expect(screen.getByText('assistant.studio.who')).toBeTruthy();
  });

  it('who owes: the same total as Owed to you, with a link to it', () => {
    owedClients = [client('p1', 35000), client('p2', 10000)];
    show({ kind: 'who_owes', person: null, period: 'this_month' });
    expect(screen.getByText(/assistant\.studio\.owes/).textContent).toContain('₪450');
    expect(screen.getAllByRole('link').map((a) => a.getAttribute('href'))).toContain('/admin/finance/owed');
  });

  it('income: Finance’s own figure for the month', () => {
    show({ kind: 'income', person: null, period: 'this_month' });
    expect(screen.getByText(/assistant\.studio\.income/).textContent).toContain('₪1,200');
  });

  describe('step 2: classes, bookings and projects', () => {
    const maya = [{ n: 1, typed: 'Maya Thornby', ids: ['p1'] }];

    it('who is in a class, and who came to its last session', () => {
      show({ kind: 'class_register', person: null, period: 'this_month', about: 'Tuesday ballet' });
      expect(screen.getByText(/assistant\.studio\.class_in/).textContent).toContain('"count":2');
      expect(screen.getByText('assistant.studio.class_came')).toBeTruthy();
      expect(screen.getByText('assistant.studio.class_missed')).toBeTruthy();
      // Someone who left the class isn't listed.
      expect(screen.queryByText('Left')).toBeNull();
    });

    it('two classes fit: asks which, politely, then answers', () => {
      show({ kind: 'class_register', person: null, period: 'this_month', about: 'ballet' });
      expect(screen.getByText('assistant.studio.class_which')).toBeTruthy();
      fireEvent.click(screen.getAllByRole('button', { name: 'Ballet' })[1]);
      expect(screen.getByText(/assistant\.studio\.class_in/)).toBeTruthy();
    });

    it("a client's classes, the form still to sign, and their parent", () => {
      show({ kind: 'person_classes', person: 1, period: 'this_month' }, maya);
      expect(screen.getByText('Ballet')).toBeTruthy();
      expect(screen.queryByText('Mini session')).toBeNull();
      expect(screen.getByText('assistant.studio.form_unsigned')).toBeTruthy();
      expect(screen.getByText(/assistant\.studio\.parent/).textContent).toContain('Dana Thornby');
    });

    it('class cards in use: classes left', () => {
      show({ kind: 'class_card', person: 1, period: 'this_month' }, maya);
      expect(screen.getByText(/assistant\.studio\.class_card_left/).textContent).toContain('"left":3');
      expect(screen.queryByText(/Old card/)).toBeNull();
    });

    it('next booking, who is booked, who missed', () => {
      const first = show({ kind: 'next_booking', person: 1, period: 'this_month' }, maya);
      expect(screen.getByText(/assistant\.studio\.next_on/).textContent).toContain('Mini session');
      first.unmount();
      const booked = show({ kind: 'booked', person: null, period: 'today' });
      expect(screen.getByText(/assistant\.studio\.booked/).textContent).toContain('"count":1');
      expect(screen.getByRole('link', { name: 'Maya Thornby' })).toBeTruthy();
      booked.unmount();
      show({ kind: 'missed', person: null, period: 'today' });
      expect(screen.getByRole('link', { name: 'Maya Pemberly' })).toBeTruthy();
    });

    it("a client's projects with the gallery, and quotes waiting", () => {
      const projects = show({ kind: 'person_projects', person: 1, period: 'this_month' }, maya);
      expect(screen.getByRole('link', { name: 'Family shoot' }).getAttribute('href')).toBe('/admin/projects/j1');
      expect(screen.getByText(/assistant\.studio\.gallery_sent/)).toBeTruthy();
      expect(screen.queryByText('Other')).toBeNull();
      projects.unmount();
      show({ kind: 'quotes_waiting', person: null, period: 'this_month' });
      expect(screen.getByText(/assistant\.studio\.quotes/).textContent).toContain('"count":1');
      expect(screen.getByRole('link', { name: 'Maya Thornby' }).getAttribute('href')).toBe('/admin/projects/quotes/q1');
    });
  });
});
