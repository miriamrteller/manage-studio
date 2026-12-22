// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import en from '@/i18n/en.json';

// A tidier parent account (workflow audit C14 to C16, owner yes 22 Dec 2026), once released.
const owed = vi.hoisted(() => ({ items: [] as Array<Record<string, unknown>> }));
vi.mock('@/components/Dashboard/useParentPortal', () => ({
  useParentPortal: () => ({
    isLoading: false,
    error: null,
    data: {
      guardian: { personId: 'g1', accountId: 'a1', accountMemberId: 'm1', name: 'Pat Parent', email: null, phone: null, dateOfBirth: null },
      guardianMissing: false,
      children: [
        { id: 'c1', tenant_id: 't1', user_profile_id: null, account_id: 'a1', name: 'Kid One', email: null, date_of_birth: '2018-05-01', medical_notes: null, allergies: null, photo_consent: false, media_consent: false, status: 'active', created_at: '2026-01-01T00:00:00Z' },
      ],
      enrolmentsByPerson: { g1: [], c1: [] },
      payments: [],
    },
  }),
}));
vi.mock('@/features/whats-new/useEarlyFeatures', () => ({ useIsReleased: () => (id: string) => id === 'tidier_parent_account' }));
vi.mock('@/components/Dashboard/useMyOwed', () => ({ useMyOwed: () => ({ data: owed.items }) }));
vi.mock('@/hooks/useTenant', () => ({ useTenant: () => ({ id: 't1', subdomain: 'ballet', name: 'Ballet', currency: 'ILS' }) }));
vi.mock('@/hooks/useWorkModes', () => ({ useWorkModes: () => ({ classes: true, projects: false, appointments: false, families: true }) }));
vi.mock('@/features/class-cards/components/PortalClassCards', () => ({ PortalClassCards: () => null }));
vi.mock('@/features/shop/components/PortalShop', () => ({ PortalShop: () => null }));
vi.mock('@/components/legal/PersonConsentPanel', () => ({ PersonConsentPanel: ({ title }: { title: string }) => <p>consents for {title}</p> }));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, vars?: Record<string, unknown>) =>
      String(key.split('.').reduce<unknown>((n, p) => (n as Record<string, unknown> | undefined)?.[p], en) ?? key).replace(
        /\{\{(\w+)\}\}/g,
        (_, name: string) => String(vars?.[name] ?? ''),
      ),
    i18n: { language: 'en' },
  }),
}));

import { ParentPortal } from '@/components/Dashboard/ParentPortal';

function renderPortal() {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <ParentPortal />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('tidier parent account', () => {
  it('one Enrol per person, Enrol someone else below, no Register at the top, Myself under the children', () => {
    owed.items = [];
    renderPortal();
    expect(screen.queryByRole('button', { name: en.pages.portal.enrol_new })).toBeNull();
    expect(screen.getAllByRole('button', { name: en.pages.classes.enrol })).toHaveLength(2);
    expect(screen.getByRole('button', { name: en.pages.portal.enrol_someone_else })).toBeInTheDocument();
    const children = screen.getByRole('heading', { name: en.pages.portal.children_heading });
    const myself = screen.getByRole('heading', { name: en.pages.portal.myself_heading });
    expect(children.compareDocumentPosition(myself) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('consents are not on the home of the account', () => {
    owed.items = [];
    renderPortal();
    expect(screen.queryByText('consents for Kid One')).toBeNull();
    expect(screen.queryByRole('heading', { name: en.legal.consents.portal_heading })).toBeNull();
  });

  it('shows what is still to pay with a Pay button for one class place', () => {
    owed.items = [
      { key: 'first:e1', kind: 'class_place', personId: 'c1', personName: 'Kid One', name: 'Ballet', forWhat: null, context: null, amountMinor: 25000, currency: 'ILS', since: '2026-12-01', dueDate: null, requestId: null, engagementId: 'e1', publicToken: null, proofSent: false },
    ];
    renderPortal();
    const bar = screen.getByText(/still to pay/i).closest('div') as HTMLElement;
    expect(bar.textContent).toMatch(/250/);
    expect(within(bar).getByRole('button', { name: en.pages.jobs.client_portal.pay })).toBeInTheDocument();
  });
});
