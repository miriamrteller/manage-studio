// @vitest-environment jsdom
/**
 * Photographer screens beyond the Clients page: no class/level/season/family
 * wording or options. Dance tenants keep everything.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import { NotificationBlastForm } from '@/features/notifications-admin/components/NotificationBlastForm';
import { FinancePeriodSelector } from '@/features/finance-admin/components/FinancePeriodSelector';
import { managePackagesPath } from '@/features/classes/lib/managePackagesPath';
import i18n from '@/i18n/i18n';
import { setStudioWords } from '@/i18n/studioWords';
import { GENERAL_WORDS, resolveClassLabels, resolveStudioWords } from '@shared/index';
import { renderInApp, setLanguage, setTenant } from './helpers/verticalHarness';

vi.mock('@/hooks/useTenant', async () => (await import('./helpers/fakeTenantState')).tenantHookMock());
vi.mock('@/hooks/useLanguage', async () => (await import('./helpers/fakeTenantState')).languageHookMock());
vi.mock('@/lib/supabase', () => ({ supabase: { from: vi.fn(), rpc: vi.fn(), functions: { invoke: vi.fn() } } }));
vi.mock('@/features/classes/hooks/useClasses', () => ({ useClasses: () => ({ classes: [], isLoading: false }) }));
vi.mock('@/features/levels/hooks/useLevels', () => ({ useLevels: () => ({ levels: [], isLoading: false }) }));
vi.mock('@/features/notifications-admin/hooks/useNotificationBlast', () => ({
  useNotificationBlast: () => ({ previewRecipients: vi.fn(), isPreviewing: false, sendBlast: vi.fn(), isSending: false }),
}));

beforeEach(async () => {
  await setLanguage('en');
});

describe('notification audiences', () => {
  it('photographer: All clients (and leads); no account picker, one client is emailed from their page (en, he)', async () => {
    setTenant('photographer');
    const { unmount } = renderInApp(<NotificationBlastForm />);
    expect(screen.getByRole('radio', { name: 'Everyone with a booking now' })).toBeInTheDocument();
    expect(screen.queryByRole('radio', { name: 'By account' })).toBeNull();
    expect(screen.queryByRole('radio', { name: 'By level' })).toBeNull();
    expect(screen.queryByRole('radio', { name: 'By class' })).toBeNull();
    unmount();
    await setLanguage('he');
    renderInApp(<NotificationBlastForm />);
    expect(screen.getByRole('radio', { name: 'כל מי שיש לו הזמנה עכשיו' })).toBeInTheDocument();
    expect(screen.queryByRole('radio', { name: 'לפי רמה' })).toBeNull();
    expect(screen.queryByRole('radio', { name: 'כל המשפחות' })).toBeNull();
  });

  it('dance: unchanged', () => {
    setTenant('dance');
    renderInApp(<NotificationBlastForm />);
    for (const name of ['Everyone with a class or booking now', 'By level', 'By class']) {
      expect(screen.getByRole('radio', { name })).toBeInTheDocument();
    }
    expect(screen.queryByRole('radio', { name: 'By account' })).toBeNull();
  });
});

describe('finance period', () => {
  it('photographer: no "Active term"', () => {
    setTenant('photographer');
    renderInApp(<FinancePeriodSelector />);
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(['This month', 'Last month', 'This year', 'Last year']);
  });

  it('dance: keeps the active-season option', () => {
    setTenant('dance');
    renderInApp(<FinancePeriodSelector />);
    expect(screen.getByRole('option', { name: 'Active season' })).toBeInTheDocument();
  });
});

describe('manage packages link', () => {
  it('without Classes it goes to Packages, with Classes to the class manager', () => {
    expect(managePackagesPath(false)).toBe('/admin/bookings/packages');
    expect(managePackagesPath(true)).toBe('/admin/classes');
  });
});

describe('photographer overlay wording', () => {
  // As a photographer studio reads it: the overlay, with its word for the work.
  beforeAll(() => setStudioWords(resolveStudioWords({}, 'photographer')));
  afterAll(() => setStudioWords(GENERAL_WORDS));
  const t = (lng: 'en' | 'he', key: string) => i18n.getFixedT(lng, 'photographer')(key);
  it.each([
    ['finance.charge_type.initial', 'Shoot payment', 'תשלום צילום'],
    ['pages.billing.empty_message', 'Create a billing account to link clients and track payments.', 'צרו חשבון תשלום כדי לקשר לקוחות ולעקוב אחר תשלומים.'],
  ])('%s', (key, en, he) => {
    expect(t('en', key)).toBe(en);
    expect(t('he', key)).toBe(he);
  });

  it('class pages keep class wording for photographers', () => {
    expect(t('en', 'pages.admin_classes.title')).toBe('Manage {{entity}}');
    expect(t('he', 'pages.admin_classes.title')).toBe('ניהול שיעורים');
    expect(resolveClassLabels({}, 'en')).toEqual({ singular: 'Class', plural: 'Classes' });
    expect(resolveClassLabels({}, 'he')).toEqual({ singular: 'שיעור', plural: 'שיעורים' });
    expect(resolveClassLabels({ offering: { singular: 'Workshop', plural: 'Workshops' } }, 'en').plural).toBe('Workshops');
  });
});
