/**
 * Every action where people look for it, for a studio with classes (owner, 29 Dec 2026; see
 * actionsEverywhere.test.tsx). The real screens on the example dance studio, in English and
 * Hebrew: the family page, the class register for the office, and nothing new for a teacher.
 * Run: pnpm -C apps/web test actionsEverywhere
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, within } from '@testing-library/react';

vi.mock('./seed', async () => import('./ballet/seed'));
vi.mock('@/lib/supabase', async () => import('./supabase'));
vi.mock('@/hooks/useTenant', async () => (await import('../__tests__/helpers/fakeTenantState')).tenantHookMock());
vi.mock('@/hooks/useLanguage', async () => (await import('../__tests__/helpers/fakeTenantState')).languageHookMock());
vi.mock('@/features/class-cards/hooks/useClassCardsEnabled', () => ({ useClassCardsEnabled: () => false }));
vi.mock('@/features/attendance/service', async (orig) => ({
  ...(await orig<typeof import('@/features/attendance/service')>()),
  fetchClassRegister: async () => ({
    runs: true,
    students: [
      { person_id: 'p1', name: 'Maya', enrolled: true, attended: null },
      { person_id: 'p2', name: 'Tamar', enrolled: false, attended: true },
    ],
  }),
}));

import { demoClient, signInAs } from './demoClient';
import type { Row } from './fakeSupabase';
import i18n from '@/i18n/i18n';
import { renderInApp, setLanguage, setTenant } from '../__tests__/helpers/verticalHarness';
import { FamilyDetail } from '@/features/families/components/FamilyDetail';
import { ClassRegister } from '@/features/attendance/components/ClassRegister';

const db = () => demoClient.db as Record<string, Row[]>;
const t = (key: string, o?: Record<string, unknown>) => i18n.t(key, o);

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  // jsdom has no dialogs of its own.
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  HTMLDialogElement.prototype.close = function () { this.open = false; };
  demoClient.pace = 0;
  signInAs('admin');
  setTenant('dance', db().tenants[0]);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe.each(['en', 'he'] as const)('classes: actions where people look for them, in %s', (language) => {
  beforeEach(() => setLanguage(language));

  it('a family: call or WhatsApp the parent, and each child opens, with both payment buttons', async () => {
    const child = db().people.find((p) => p.account_id && p.date_of_birth)!;
    renderInApp(<FamilyDetail id={String(child.account_id)} />);
    const link = await screen.findByRole('link', { name: String(child.name) });
    expect(link).toHaveAttribute('href', `/admin/people/${child.id}`);
    expect(screen.getByRole('link', { name: /WhatsApp/ })).toBeInTheDocument();
    const row = within(link.closest('li')!);
    expect(row.getByRole('button', { name: t('ask_payment.button') })).toBeInTheDocument();
    fireEvent.click(row.getByRole('button', { name: t('client_actions.payment.button') }));
    expect(await screen.findByRole('dialog', { name: t('client_actions.payment.title', { name: child.name }) })).toBeInTheDocument();
  });

  it('the register: the office opens a pupil, records a payment and emails the class', async () => {
    renderInApp(<ClassRegister offeringId="o1" className="Ballet" dayOfWeek={1} isAdmin initialDate="2026-11-09" />);
    expect(await screen.findByRole('link', { name: 'Maya' })).toHaveAttribute('href', '/admin/people/p1');
    expect(screen.getAllByRole('button', { name: t('client_actions.payment.button') })).toHaveLength(2);
    expect(screen.getByRole('button', { name: t('attendance.register.email_class') })).toBeInTheDocument();
  });

  it("the register: a teacher sees no clients' pages, payments or emails", async () => {
    renderInApp(<ClassRegister offeringId="o1" className="Ballet" dayOfWeek={1} isAdmin={false} initialDate="2026-11-09" />);
    expect(await screen.findByText('Maya')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Maya' })).toBeNull();
    expect(screen.queryByRole('button', { name: t('client_actions.payment.button') })).toBeNull();
    expect(screen.queryByRole('button', { name: t('attendance.register.email_class') })).toBeNull();
  });
});
