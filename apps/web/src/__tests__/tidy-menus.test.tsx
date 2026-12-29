// @vitest-environment jsdom
/**
 * Tidier menus (owner, 26 Dec 2026): Settings opens on All settings in groups, Your plan has
 * its own tab and menu line, Notifications is called Messages, and the page title sits above the
 * tabs. Before "tidy_menus" reaches a studio, everything stays as it was; no page is taken away.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import { renderInApp, setLanguage, setTenant } from './helpers/verticalHarness';

vi.mock('@/hooks/useTenant', async () => (await import('./helpers/fakeTenantState')).tenantHookMock());
vi.mock('@/hooks/useLanguage', async () => (await import('./helpers/fakeTenantState')).languageHookMock());
vi.mock('@/hooks/useCurrentUser', () => ({
  useCurrentUser: () => ({ user: { id: 'u1', email: 'a@x.test', role: ['tenant_admin'] }, isLoading: false, isProfileChecked: true }),
}));
vi.mock('@/hooks/useFeatureGate', () => ({ useFeatureGate: () => ({ hasFeature: () => true }) }));
vi.mock('@/features/scheduling/useBookingEnabled', () => ({ useBookingEnabled: () => true }));
vi.mock('@/components/ReportProblem', () => ({ useReportProblem: () => ({ canReport: false, openReportProblem: vi.fn() }) }));
vi.mock('@/components/Navigation/NavDrawerContext', () => ({
  useNavDrawer: () => ({
    isOpen: true, isPinned: true, isOverlay: false, isIconsOnly: false, close: vi.fn(),
    toggleIconsOnly: vi.fn(), closeOnNavigate: vi.fn(), menuButtonRef: { current: null },
  }),
}));
vi.mock('@/lib/supabase', () => ({ supabase: { auth: { signOut: vi.fn() }, rpc: vi.fn(), from: vi.fn() } }));
const state = vi.hoisted(() => ({ released: true, showsPlan: true }));
vi.mock('@/features/whats-new/useEarlyFeatures', () => ({
  useIsReleased: () => (id: string) => (id === 'tidy_menus' ? state.released : true),
}));
vi.mock('@/features/settings/lib/platformPlanShown', () => ({ useShowsPlatformPlan: () => state.showsPlan }));
vi.mock('@/features/settings/components/PlatformPlanSection', () => ({ PlatformPlanSection: () => null }));

import { AreaTabs } from '@/components/Navigation/AreaTabs';
import { NavDrawer } from '@/components/Navigation/NavDrawer';
import { SettingsOverview } from '@/features/settings/components/SettingsOverview';

function renderTabs(path: string) {
  setTenant('dance');
  return renderInApp(<AreaTabs />, { path: path.split('?')[0], initialEntry: path });
}
const tabLabels = () =>
  within(screen.getByRole('navigation')).getAllByRole('link').map((a) => a.textContent ?? '');

beforeEach(async () => {
  state.released = true;
  state.showsPlan = true;
  await setLanguage('en');
});
afterEach(async () => {
  await setLanguage('en');
});

describe('tidy menus, once out for the studio', () => {
  it('Settings opens on All settings, titled Settings, with every tab in its group order', () => {
    renderTabs('/admin/settings');
    expect(screen.getByRole('heading', { level: 1, name: 'Settings' })).toBeTruthy();
    expect(tabLabels()).toEqual([
      'All settings', 'Name & contact', 'How you work', 'Look & logo', 'Language', 'Extra features',
      'Import sheets', 'Your columns',
      'Your plan', 'Online payments', 'Receipts & invoices', 'Forms to sign', 'Legal documents',
      'Sign-in & security',
      // The provider set-up pages this studio has (listed under Getting paid on All settings).
      'Payment provider', 'Invoicing provider',
    ]);
    // On a phone the overview lists the groups, so the tab row isn't repeated there.
    expect(screen.getByRole('navigation').parentElement?.className).toContain('hidden md:block');
  });

  it('a tab other than the first is titled with its own name, and the tabs show on a phone', () => {
    renderTabs('/admin/settings?tab=plan');
    expect(screen.getByRole('heading', { level: 1, name: 'Your plan' })).toBeTruthy();
    expect(screen.getByRole('navigation').parentElement?.className).not.toContain('hidden');
  });

  it('Your plan is left out for a studio that has no OpalSwift plan to see', () => {
    state.showsPlan = false;
    renderTabs('/admin/settings');
    expect(tabLabels()).not.toContain('Your plan');
  });

  it('Notifications is called Messages', () => {
    renderTabs('/admin/people/notifications');
    expect(tabLabels()).toContain('Messages');
    expect(tabLabels()).not.toContain('Notifications');
  });

  it('the menu has Your plan under Settings', () => {
    setTenant('dance');
    renderInApp(<NavDrawer />, { path: '/admin' });
    expect(screen.getByRole('button', { name: 'Your plan' })).toBeTruthy();
  });

  it('All settings shows the five groups, each tab once, with a line on what it is for', () => {
    setTenant('dance');
    renderInApp(<SettingsOverview />, { path: '/admin/settings' });
    expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual([
      'Your business', 'Your data', 'Getting paid', 'Forms and legal', 'Sign-in',
    ]);
    expect(screen.getByRole('link', { name: /Your plan/ })).toHaveAttribute('href', '/admin/settings?tab=plan');
    expect(screen.getByRole('link', { name: /Forms to sign/ })).toHaveAttribute('href', '/admin/settings/waivers');
    // Owner, 28 Dec 2026: "no import in settings". It is a row of its own, beside Your columns.
    const data = screen.getByRole('heading', { name: 'Your data' }).parentElement!;
    expect(within(data).getAllByRole('link').map((a) => a.getAttribute('href'))).toEqual([
      '/admin/import?from=settings', '/admin/settings/your-columns',
    ]);
    expect(screen.getAllByRole('link', { name: /Import sheets/ })).toHaveLength(1);
    // Nothing in Settings is left off: the provider set-up pages sit under Getting paid.
    const paid = screen.getByRole('heading', { name: 'Getting paid' }).parentElement!;
    expect(within(paid).getByRole('link', { name: /Payment provider/ })).toBeTruthy();
  });

  it('Hebrew: All settings and Messages read naturally', async () => {
    await setLanguage('he');
    renderTabs('/admin/settings');
    expect(tabLabels()[0]).toBe('כל ההגדרות');
    expect(tabLabels()).toContain('המנוי שלך');
  });
});

describe('before tidy menus reaches the studio', () => {
  it('Settings opens on Look & logo as before, with no title above the tabs', () => {
    state.released = false;
    renderTabs('/admin/settings');
    expect(tabLabels()[0]).toBe('Look & logo');
    expect(tabLabels()).toContain('Forms to sign');
    expect(tabLabels()).not.toContain('All settings');
    expect(tabLabels()).not.toContain('Your plan');
    expect(screen.queryByRole('heading', { level: 1 })).toBeNull();
  });

  it('Settings already has Import sheets, beside Extra features (it never waits for the 1st)', () => {
    state.released = false;
    renderTabs('/admin/settings');
    const labels = tabLabels();
    expect(labels[labels.indexOf('Extra features') + 1]).toBe('Import sheets');
    expect(labels.filter((l) => l === 'Import sheets')).toHaveLength(1);
  });

  it('Notifications keeps its name', () => {
    state.released = false;
    renderTabs('/admin/people/notifications');
    expect(tabLabels()).toContain('Notifications');
  });
});
