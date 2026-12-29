// @vitest-environment jsdom
/**
 * Settings "Your business": "How do clients work with you?" (Classes / Projects / Appointments,
 * with "Parents pay for children" under Classes) saves through the audited setter, and switching
 * classes off only informs (never refuses). Every tick saves the moment it is tapped, with
 * "Saved. Undo" (bug: HQ switched Classes off on 24 Dec 2026 and it never saved, because the
 * Save button at the bottom was missed).
 * Run: pnpm -C apps/web test business-settings.test.tsx
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BusinessSettings } from '../features/settings/components/BusinessSettings';

const { rpc, countResult, tenantState, legal, sports } = vi.hoisted(() => ({
  rpc: vi.fn(),
  countResult: { count: 0 },
  tenantState: {} as Record<string, unknown>,
  legal: { data: null as null | { healthDeclarations: boolean } },
  sports: { released: false, saved: false },
}));

vi.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: (...a: unknown[]) => rpc(...a),
    from: () => ({ select: () => ({ eq: () => Promise.resolve({ count: countResult.count, error: null }) }) }),
  },
}));
vi.mock('@/hooks/useTenant', () => ({ useTenant: () => ({ id: 'tenant-1', ...tenantState }) }));
vi.mock('@/legal/useLegalDocument', () => ({ useTenantLegalProfile: () => ({ data: legal.data, isLoading: false }) }));
vi.mock('@/lib/query-client', () => ({ default: { invalidateQueries: vi.fn() } }));
vi.mock('@/features/whats-new/useEarlyFeatures', () => ({ useIsReleased: () => () => sports.released }));
// "Your field" has its own test (business-field-setting.test.tsx).
vi.mock('@/features/settings/components/BusinessFieldSetting', () => ({ BusinessFieldSetting: () => null }));
vi.mock('@/features/health-fund/service', () => ({
  HEALTH_FUND_KEY: ['health-fund'],
  fetchSportsFitness: async () => sports.saved,
}));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (k: string, o?: { count?: number }) => (o?.count !== undefined ? `${k}:${o.count}` : k), i18n: { language: 'en' } }),
}));

afterEach(() => {
  cleanup();
  rpc.mockReset();
  countResult.count = 0;
  legal.data = null;
  sports.released = false;
  sports.saved = false;
  for (const k of Object.keys(tenantState)) delete tenantState[k];
});

const wrap = () => render(<QueryClientProvider client={new QueryClient()}><BusinessSettings /></QueryClientProvider>);
const profile = (over = {}) => ({ paymentFlow: 'recurring', teachesClasses: true, familyAccounts: true, clientBooking: true, ...over });

describe('BusinessSettings', () => {
  it('shows the studio\'s current choices and starts with nothing to save', () => {
    tenantState.profile = profile();
    wrap();
    expect(screen.getByRole('checkbox', { name: /work_classes_label/ })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: /work_projects_label/ })).not.toBeChecked();
    expect(screen.getByRole('checkbox', { name: /work_appointments_label/ })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: /families_label/ })).toBeChecked();
    // Nothing waits for a Save button any more.
    expect(screen.queryByRole('button', { name: 'settings.business.save' })).toBeNull();
    expect(rpc).not.toHaveBeenCalled();
  });

  it('bug classes-off-never-saved (24 Dec 2026): unticking Classes saves at once, and Undo puts it back', async () => {
    tenantState.profile = profile();
    rpc.mockResolvedValue({ error: null });
    wrap();
    fireEvent.click(screen.getByRole('checkbox', { name: /work_classes_label/ }));
    await waitFor(() =>
      expect(rpc).toHaveBeenCalledWith('set_business_profile', expect.objectContaining({ p_teaches_classes: false })),
    );
    expect(await screen.findByText('common.saved_undo.saved')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'common.saved_undo.undo' }));
    await waitFor(() => expect(rpc).toHaveBeenCalledTimes(2));
    expect(rpc.mock.calls[1][1]).toMatchObject({ p_teaches_classes: true, p_family_accounts: true });
    expect(screen.getByRole('checkbox', { name: /work_classes_label/ })).toBeChecked();
  });

  it('a save that fails shows the real setting again and says so', async () => {
    tenantState.profile = profile();
    rpc.mockResolvedValue({ error: { message: 'nope' } });
    wrap();
    fireEvent.click(screen.getByRole('checkbox', { name: /work_classes_label/ }));
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.getByRole('checkbox', { name: /work_classes_label/ })).toBeChecked();
  });

  it('saves every choice through set_business_profile', async () => {
    tenantState.profile = profile({ teachesClasses: false, familyAccounts: false });
    rpc.mockResolvedValue({ error: null });
    wrap();
    // Families only show under Classes.
    expect(screen.queryByRole('checkbox', { name: /families_label/ })).toBeNull();
    fireEvent.click(screen.getByRole('checkbox', { name: /work_projects_label/ }));
    fireEvent.click(screen.getByRole('checkbox', { name: /work_classes_label/ }));
    fireEvent.click(await screen.findByRole('checkbox', { name: /families_label/ }));
    await waitFor(() => expect(rpc).toHaveBeenCalledTimes(3));
    await waitFor(() =>
      expect(rpc).toHaveBeenLastCalledWith('set_business_profile', {
        p_tenant_id: 'tenant-1',
        p_payment_flow: 'both',
        p_teaches_classes: true,
        p_family_accounts: true,
        p_client_booking: true,
      }),
    );
  });

  it('a photographer: Projects only saves the project flow, no classes, families or slots', async () => {
    tenantState.profile = profile({ paymentFlow: 'project', teachesClasses: false, familyAccounts: false });
    rpc.mockResolvedValue({ error: null });
    wrap();
    expect(screen.getByRole('checkbox', { name: /work_projects_label/ })).toBeChecked();
    fireEvent.click(screen.getByRole('checkbox', { name: /work_appointments_label/ }));
    await waitFor(() =>
      expect(rpc).toHaveBeenCalledWith('set_business_profile', {
        p_tenant_id: 'tenant-1',
        p_payment_flow: 'project',
        p_teaches_classes: false,
        p_family_accounts: false,
        p_client_booking: false,
      }),
    );
  });

  it('switching classes off with active enrolments saves, then shows a dismissible notice', async () => {
    tenantState.profile = profile();
    countResult.count = 3;
    rpc.mockResolvedValue({ error: null });
    wrap();
    fireEvent.click(screen.getByRole('checkbox', { name: /work_classes_label/ }));
    expect(await screen.findByText('settings.business.classes_off_notice:3')).toBeTruthy();
    expect(rpc).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'settings.business.dismiss' }));
    expect(screen.queryByText('settings.business.classes_off_notice:3')).toBeNull();
  });

  it('no notice when there are no active enrolments', async () => {
    tenantState.profile = profile();
    rpc.mockResolvedValueOnce({ error: null });
    wrap();
    fireEvent.click(screen.getByRole('checkbox', { name: /work_classes_label/ }));
    await waitFor(() => expect(rpc).toHaveBeenCalled());
    await screen.findByText('common.saved_undo.saved');
    expect(screen.queryByText(/classes_off_notice/)).toBeNull();
  });

  it('"Clients sign a health declaration": shown filled in from the field, saved only when changed', async () => {
    tenantState.profile = profile();
    legal.data = { healthDeclarations: true };
    rpc.mockResolvedValue({ error: null });
    wrap();
    const health = screen.getByRole('checkbox', { name: 'settings.business.health_label' });
    expect(health).toBeChecked();
    expect(screen.getByText('studio_setup.filled_for_you')).toBeTruthy();
    fireEvent.click(screen.getByRole('checkbox', { name: /work_appointments_label/ }));
    await waitFor(() => expect(rpc).toHaveBeenCalledTimes(1));
    expect(rpc.mock.calls[0][1]).not.toHaveProperty('p_health_declaration');
    fireEvent.click(health);
    await waitFor(() => expect(rpc).toHaveBeenCalledTimes(2));
    expect(rpc.mock.calls[1][1]).toMatchObject({ p_health_declaration: false });
  });

  it('"Sports or fitness classes": under Classes once it is out, off to start with, saved only when changed', async () => {
    tenantState.profile = profile();
    sports.released = true;
    rpc.mockResolvedValue({ error: null });
    wrap();
    const tick = await screen.findByRole('checkbox', { name: 'settings.business.sports_label' });
    expect(tick).not.toBeChecked();
    fireEvent.click(tick);
    await waitFor(() => expect(rpc).toHaveBeenCalledTimes(1));
    expect(rpc.mock.calls[0][1]).toMatchObject({ p_sports_fitness: true });
  });

  it('"Sports or fitness classes" is not shown before it is out, or without classes', () => {
    tenantState.profile = profile({ teachesClasses: false, familyAccounts: false });
    sports.released = true;
    wrap();
    expect(screen.queryByRole('checkbox', { name: 'settings.business.sports_label' })).toBeNull();
    cleanup();
    sports.released = false;
    tenantState.profile = profile();
    wrap();
    expect(screen.queryByRole('checkbox', { name: 'settings.business.sports_label' })).toBeNull();
  });

  describe('what the studio calls its work', () => {
    const both = () => profile({ paymentFlow: 'both', teachesClasses: false, familyAccounts: false });
    const list = (index: number) => screen.getAllByRole('combobox')[index];

    it('a word saves the moment it is picked, and Undo puts the old one back', async () => {
      tenantState.profile = both();
      tenantState.word_choices = { appointment: { word: 'treatments' } };
      rpc.mockResolvedValue({ error: null });
      wrap();
      expect(list(0)).toHaveValue('projects');
      expect(list(1)).toHaveValue('treatments');
      fireEvent.change(list(0), { target: { value: 'jobs' } });
      await waitFor(() =>
        expect(rpc).toHaveBeenCalledWith('set_business_profile', {
          p_tenant_id: 'tenant-1',
          p_words: { appointment: { word: 'treatments' }, project: { word: 'jobs' } },
        }),
      );
      expect(list(0)).toHaveValue('jobs');
      fireEvent.click(await screen.findByRole('button', { name: 'common.saved_undo.undo' }));
      await waitFor(() => expect(rpc).toHaveBeenLastCalledWith('set_business_profile', { p_tenant_id: 'tenant-1', p_words: { appointment: { word: 'treatments' } } }));
      expect(list(0)).toHaveValue('projects');
    });

    it('two words picked quickly: the second save carries the first, and they go in order', async () => {
      tenantState.profile = both();
      const answers: ((v: unknown) => void)[] = [];
      rpc.mockImplementation(() => new Promise((done) => answers.push(done)));
      wrap();
      fireEvent.change(list(0), { target: { value: 'jobs' } });
      fireEvent.change(list(1), { target: { value: 'sessions' } });
      await waitFor(() => expect(rpc).toHaveBeenCalledTimes(1));
      expect(rpc.mock.calls[0][1].p_words).toEqual({ project: { word: 'jobs' } });
      answers[0]({ error: null });
      await waitFor(() => expect(rpc).toHaveBeenCalledTimes(2));
      expect(rpc.mock.calls[1][1].p_words).toEqual({ project: { word: 'jobs' }, appointment: { word: 'sessions' } });
      answers[1]({ error: null });
      expect(await screen.findByText('common.saved_undo.saved')).toBeTruthy();
      expect(list(0)).toHaveValue('jobs');
      expect(list(1)).toHaveValue('sessions');
    });

    it('a save that fails shows the word that is really saved, and says so', async () => {
      tenantState.profile = both();
      rpc.mockResolvedValue({ error: { message: 'nope' } });
      wrap();
      fireEvent.change(list(0), { target: { value: 'jobs' } });
      expect(await screen.findByRole('alert')).toBeTruthy();
      expect(list(0)).toHaveValue('projects');
    });

    it('a studio with only classes is not asked', () => {
      tenantState.profile = profile({ clientBooking: false });
      wrap();
      expect(screen.queryByRole('combobox')).toBeNull();
    });
  });
});
