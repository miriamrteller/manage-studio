// @vitest-environment jsdom
/**
 * Health fund apps (sports or fitness studios): the shared rules for rates and what each app
 * owes, the register's health fund bookings (add by name, take back, the 14+ note), and the
 * "Owed to you" line with Mark as paid.
 * Run: pnpm -C apps/web test health-fund-apps.test.tsx
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, fireEvent, waitFor } from '@testing-library/react';
import { healthFundOwed, healthFundRates, HEALTH_FUND_APPS } from '@shared/healthFundApps';
import { HealthFundRegister } from '@/features/health-fund/components/HealthFundRegister';
import { HealthFundOwed } from '@/features/health-fund/components/HealthFundOwed';
import { renderInApp, setLanguage, setTenant } from './helpers/verticalHarness';

vi.mock('@/hooks/useTenant', async () => (await import('./helpers/fakeTenantState')).tenantHookMock());
vi.mock('@/hooks/useLanguage', async () => (await import('./helpers/fakeTenantState')).languageHookMock());

const state = vi.hoisted(() => ({
  visits: [] as Array<{ id: string; app: string; visitor_name: string; paid: boolean }>,
  added: [] as Array<{ app: string; name: string }>,
  removed: [] as string[],
  unpaid: [] as Array<{ app: string }>,
  paid: [] as string[],
  settings: { enabled: true, apps: ['upapp', 'wow'], rates: { upapp: 2500 } as Record<string, number> },
}));

vi.mock('@/features/health-fund/hooks/useHealthFundApps', () => ({
  useHealthFundAvailable: () => true,
  useHealthFundAppsOn: () => state.settings.enabled,
  useHealthFundSettings: () => ({ data: state.settings }),
}));

vi.mock('@/features/health-fund/service', async (orig) => {
  const actual = await orig<typeof import('@/features/health-fund/service')>();
  return {
    ...actual,
    fetchHealthFundVisits: async () => state.visits,
    addHealthFundVisit: async (_o: string, _d: string, app: string, name: string) => {
      state.added.push({ app, name });
    },
    removeHealthFundVisit: async (id: string) => {
      state.removed.push(id);
    },
    fetchUnpaidHealthFundVisits: async () => state.unpaid,
    markHealthFundPaid: async (app: string) => {
      state.paid.push(app);
      return 1;
    },
  };
});

beforeEach(async () => {
  state.visits = [];
  state.added = [];
  state.removed = [];
  state.unpaid = [];
  state.paid = [];
  state.settings = { enabled: true, apps: ['upapp', 'wow'], rates: { upapp: 2500 } };
  setTenant('dance');
  await setLanguage('en');
});

describe('health fund rules', () => {
  it('keeps only positive whole rates for known apps', () => {
    expect(healthFundRates({ upapp: 2500, wow: 0, fit_plus: 12.5, other: 100 })).toEqual({ upapp: 2500 });
    expect(healthFundRates(null)).toEqual({});
  });

  it('counts unpaid visits per app, in the apps order, with the amount only when a rate is set', () => {
    const lines = healthFundOwed([{ app: 'wow' }, { app: 'upapp' }, { app: 'upapp' }, { app: 'nope' }], { upapp: 2500 });
    expect(lines).toEqual([
      { app: 'upapp', visits: 2, amountMinor: 5000 },
      { app: 'wow', visits: 1, amountMinor: null },
    ]);
    expect(HEALTH_FUND_APPS).toEqual(['upapp', 'wow', 'fit_plus', 'active_plus']);
  });
});

describe('Register: health fund bookings', () => {
  it('adds a booking by name, shows the 14+ note, and takes one back', async () => {
    state.visits = [{ id: 'v1', app: 'wow', visitor_name: 'Visitor One', paid: false }];
    renderInApp(<HealthFundRegister offeringId="o1" date="2026-12-21" />);
    expect(await screen.findByText('1 booked through a health fund app')).toBeInTheDocument();
    expect(screen.getByText('WOW')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Add a health fund booking' }));
    expect(screen.getByText('Health fund apps are for members aged 14 and over.')).toBeInTheDocument();
    const add = screen.getByRole('button', { name: 'Add' });
    expect(add).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Visitor Two' } });
    fireEvent.click(add);
    await waitFor(() => expect(state.added).toEqual([{ app: 'upapp', name: 'Visitor Two' }]));

    fireEvent.click(screen.getByRole('button', { name: 'Remove Visitor One' }));
    await waitFor(() => expect(state.removed).toEqual(['v1']));
  });

  it('asks to tick the apps first when none is ticked', async () => {
    state.settings = { enabled: true, apps: [], rates: {} };
    renderInApp(<HealthFundRegister offeringId="o1" date="2026-12-21" />);
    expect(await screen.findByText(/Tick the apps you are on/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add a health fund booking' })).toBeNull();
  });
});

describe('Owed to you: health fund apps', () => {
  it('shows what each app owes and marks an app paid', async () => {
    state.unpaid = [{ app: 'upapp' }, { app: 'upapp' }, { app: 'wow' }];
    renderInApp(<HealthFundOwed />);
    const section = await screen.findByTestId('owed-health-fund');
    expect(section).toHaveTextContent('2 visits');
    expect(section).toHaveTextContent('50');
    expect(section).toHaveTextContent('Add what this app pays per visit to see the amount.');
    fireEvent.click(screen.getAllByRole('button', { name: 'Mark as paid' })[0]);
    await waitFor(() => expect(state.paid).toEqual(['upapp']));
  });

  it('shows nothing when it is off or nothing is owed', async () => {
    renderInApp(<HealthFundOwed />);
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByTestId('owed-health-fund')).toBeNull();
  });
});
