// @vitest-environment jsdom
/**
 * Settings → Features: a studio admin sees only the switches that do something, each with one line,
 * by set, and switches one off or back on through the audited set_feature_optout. Fakes only.
 * Run: pnpm -C apps/web test studio-feature-settings.test.tsx
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import en from '../i18n/en.json';
import he from '../i18n/he.json';

const { rpc, tenant } = vi.hoisted(() => ({
  rpc: vi.fn(),
  tenant: {
    profile: { paymentFlow: 'both', teachesClasses: true, familyAccounts: false, clientBooking: false } as Record<string, unknown>,
  },
}));
vi.mock('@/lib/supabase', () => ({ supabase: { rpc } }));
vi.mock('@/hooks/useTenant', () => ({ useTenant: () => ({ id: 't1', profile: tenant.profile }) }));
vi.mock('@/lib/query-client', () => ({ default: { invalidateQueries: vi.fn() } }));
vi.mock('@/features/assistant/AskAboutStudioSetting', () => ({ AskAboutStudioSetting: () => null }));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string, opts?: { defaultValue?: string }) => opts?.defaultValue ?? key, i18n: { language: 'en' } }),
}));

import {
  StudioFeatureSettings,
  featureLabelKey,
  featureWhatKey,
  STUDIO_SWITCHES,
  groupStudioFeatures,
  type StudioFeature,
} from '../features/settings/components/StudioFeatureSettings';

const f = (feature_key: string, feature_set: string, is_on = true): StudioFeature => ({
  feature_key,
  description: feature_key,
  feature_set,
  is_on,
});

afterEach(() => {
  cleanup();
  rpc.mockReset();
});

describe('rules', () => {
  it('groups by set, in the order of STUDIO_SWITCHES', () => {
    expect(
      groupStudioFeatures([
        f('billing:quotes.generate', 'projects'),
        f('scheduling:calendar.view', 'classes'),
        f('scheduling:booking.client', 'booking'),
      ]).map(([s]) => s),
    ).toEqual(['booking', 'classes', 'projects']);
  });

  it('never lists a switch that does nothing in the app (less is more, owner 23 Dec 2026)', () => {
    const groups = groupStudioFeatures([
      f('finance:export.bkmv', 'extras'),
      f('comms:reminders.whatsapp', 'extras'),
      f('billing:dunning.enabled', 'monthly'),
      f('media:gallery.gated', 'projects'),
      f('billing:quotes.generate', 'projects'),
    ]);
    expect(groups).toEqual([['projects', [f('billing:quotes.generate', 'projects')]]]);
  });

  it('every switch has an English and a Hebrew name and "what it does" line', () => {
    const get = (obj: unknown, path: string) =>
      path.split('.').reduce<unknown>((o, k) => (o as Record<string, unknown> | undefined)?.[k], obj);
    for (const { key, set } of STUDIO_SWITCHES) {
      for (const lang of [en, he]) {
        expect(get(lang, featureLabelKey(key)), key).toEqual(expect.any(String));
        expect(get(lang, featureWhatKey(key)), key).toEqual(expect.any(String));
        expect(get(lang, `settings.features.sets.${set}`), set).toEqual(expect.any(String));
      }
    }
  });
});

describe('StudioFeatureSettings', () => {
  it('lists the studio\'s features and switches one off', async () => {
    rpc.mockImplementation(async (name: string) => {
      if (name === 'studio_feature_states') {
        return {
          data: [f('billing:quotes.generate', 'projects'), f('scheduling:integration.google_calendar', 'booking', false)],
          error: null,
        };
      }
      return { data: null, error: null };
    });
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <StudioFeatureSettings />
      </QueryClientProvider>,
    );
    const quotes = await screen.findByRole('switch', { name: 'billing:quotes.generate' });
    expect(quotes).toBeChecked();
    expect(screen.getByRole('switch', { name: 'scheduling:integration.google_calendar' })).not.toBeChecked();
    expect(screen.getByRole('group', { name: 'projects' })).toBeTruthy();

    fireEvent.click(quotes);
    await waitFor(() =>
      expect(rpc).toHaveBeenCalledWith('set_feature_optout', {
        p_tenant_id: 't1',
        p_feature_key: 'billing:quotes.generate',
        p_off: true,
      }),
    );
  });

  it('bug classes-off-never-saved (24 Dec 2026): "Classes" here is the whole-area switch, saved like How you work', async () => {
    rpc.mockImplementation(async (name: string) =>
      name === 'studio_feature_states'
        ? { data: [f('offerings:structure.configure', 'classes'), f('scheduling:calendar.view', 'classes')], error: null }
        : { data: null, error: null },
    );
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <StudioFeatureSettings />
      </QueryClientProvider>,
    );
    const area = await screen.findByRole('switch', { name: 'settings.features.area.classes' });
    expect(area).toBeChecked();
    // The smaller switches sit under it.
    expect(screen.getByRole('switch', { name: 'offerings:structure.configure' })).toBeTruthy();
    fireEvent.click(area);
    await waitFor(() =>
      expect(rpc).toHaveBeenCalledWith('set_business_profile', {
        p_tenant_id: 't1',
        p_payment_flow: 'project',
        p_teaches_classes: false,
        p_family_accounts: false,
        p_client_booking: false,
      }),
    );
    expect(await screen.findByRole('button', { name: 'common.saved_undo.undo' })).toBeTruthy();
  });

  it('while an area is off, its smaller switches are hidden and the area switch shows off', async () => {
    tenant.profile = { paymentFlow: 'recurring', teachesClasses: false, familyAccounts: false, clientBooking: false };
    rpc.mockImplementation(async (name: string) =>
      name === 'studio_feature_states'
        ? { data: [f('offerings:structure.configure', 'classes'), f('billing:quotes.generate', 'projects')], error: null }
        : { data: null, error: null },
    );
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <StudioFeatureSettings />
      </QueryClientProvider>,
    );
    expect(await screen.findByRole('switch', { name: 'settings.features.area.classes' })).not.toBeChecked();
    expect(screen.getByRole('switch', { name: 'settings.features.area.projects' })).not.toBeChecked();
    expect(screen.queryByRole('switch', { name: 'offerings:structure.configure' })).toBeNull();
    expect(screen.queryByRole('switch', { name: 'billing:quotes.generate' })).toBeNull();
    tenant.profile = { paymentFlow: 'both', teachesClasses: true, familyAccounts: false, clientBooking: false };
  });
});
