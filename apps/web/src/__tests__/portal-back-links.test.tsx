// @vitest-environment jsdom
/**
 * A client who finishes an action on a public page (pay, quote, contract) gets
 * a way back to the client portal: signed in → straight to /dashboard/portal,
 * signed out → login, which returns to the portal. Plus the menu per vertical:
 * dance unchanged, photographer trimmed, photographer clients see the portal.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen } from '@testing-library/react';
import { useLocation } from 'react-router-dom';
import i18n from '@/i18n/i18n';
import EnrolCompletePage from '@/pages/EnrolCompletePage';
import { PublicPayRequest } from '@/features/jobs/components/PublicPayRequest';
import { PublicQuoteView } from '@/features/quotes/components/public/PublicQuoteView';
import { backToPortalTarget } from '@/features/jobs/components/BackToPortalButton';
import {
  buildNavSections,
  matchesTenantFilter,
  matchesProfile,
  navigationConfig,
  type NavItem,
} from '@/components/Navigation/navigationConfig';
import type { VerticalId } from '@shared/index';
import { renderInApp, setLanguage, setTenant, FAKE_TENANT_ID } from './helpers/verticalHarness';
import { profileForSkin } from './helpers/skinProfiles';

vi.mock('@/hooks/useTenant', async () => (await import('./helpers/fakeTenantState')).tenantHookMock());
vi.mock('@/hooks/useLanguage', async () => (await import('./helpers/fakeTenantState')).languageHookMock());

const auth = vi.hoisted(() => ({ user: null as null | { id: string; email: string; role: string[]; tenant_id?: string } }));
vi.mock('@/hooks/useCurrentUser', () => ({
  useCurrentUser: () => ({ user: auth.user, isLoading: false, isProfileChecked: true }),
}));

const invoke = vi.fn();
const rpc = vi.fn();
vi.mock('@/lib/supabase', () => ({
  supabase: {
    functions: { invoke: (...args: unknown[]) => invoke(...args) },
    auth: { getSession: vi.fn(async () => ({ data: { session: null } })), signInWithOtp: vi.fn(),
      onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe: vi.fn() } } })),
    },
    rpc: (...args: unknown[]) => rpc(...args),
    from: vi.fn(),
  },
}));

const payRequest = vi.hoisted(() => ({ status: 'paid' as string }));
vi.mock('@/features/jobs/services/jobPaymentService', () => ({
  JobPaymentService: {
    publicRequest: vi.fn(async () => ({
      request: {
        id: 'r1', label: 'Deposit', amountMinor: 30000, currency: 'ILS', dueDate: '2026-11-01',
        status: payRequest.status, paidAt: null, maxInstallments: 1, jobDate: '2026-11-20', jobCancelled: false,
        studio: { name: 'Lumen Studio', language: 'en', primaryColor: null, accentColor: null, logoUrl: null },
        paymentProvider: 'ypay',
      },
    })),
  },
}));

const CLIENT = { id: 'u1', email: 'client@example.com', role: ['account_holder'], tenant_id: FAKE_TENANT_ID };
const ADMIN = { id: 'u2', email: 'studio@example.com', role: ['tenant_admin'], tenant_id: FAKE_TENANT_ID };
const QUOTE_TOKEN = 'a'.repeat(64);
const ENG = '11111111-1111-4111-8111-111111111111';

/** Shows where login was asked to return to. */
function LoginProbe() {
  const location = useLocation();
  const from = (location.state as { from?: string } | null)?.from ?? '';
  return <p>LOGIN PAGE from={from}</p>;
}

const DESTINATIONS = {
  '/dashboard/portal': <p>PORTAL PAGE</p>,
  '/dashboard': <p>DASHBOARD PAGE</p>,
  '/login': <LoginProbe />,
};

class ImmediateIntersectionObserver {
  constructor(private cb: (entries: { isIntersecting: boolean }[]) => void) {}
  observe() { this.cb([{ isIntersecting: true }]); }
  disconnect() {}
  unobserve() {}
  takeRecords() { return []; }
}

beforeEach(async () => {
  await setLanguage('en');
  setTenant('photographer');
  auth.user = null;
  payRequest.status = 'paid';
  invoke.mockReset();
  rpc.mockReset();
  vi.stubGlobal('IntersectionObserver', ImmediateIntersectionObserver);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('backToPortalTarget', () => {
  it('client → portal; other signed-in user → own dashboard; guest → login back to the portal', () => {
    expect(backToPortalTarget(['account_holder'])).toEqual({ to: '/dashboard/portal' });
    expect(backToPortalTarget(['tenant_admin'])).toEqual({ to: '/dashboard' });
    expect(backToPortalTarget(null)).toEqual({ to: '/login', state: { from: '/dashboard/portal' } });
  });
});

describe('/pay/:token after paying', () => {
  const renderPay = () =>
    renderInApp(<PublicPayRequest token="tok" result={null} />, {
      path: '/pay/:token', initialEntry: '/pay/tok', extraRoutes: DESTINATIONS,
    });

  it('signed-in client → "Back to my bookings" opens the portal', async () => {
    auth.user = CLIENT;
    renderPay();
    expect(await screen.findByRole('heading', { name: 'Payment successful' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Back to my bookings' }));
    expect(await screen.findByText('PORTAL PAGE')).toBeInTheDocument();
  });

  it('signed out → sign in, returning to the portal', async () => {
    renderPay();
    fireEvent.click(await screen.findByRole('button', { name: 'Sign in to see my bookings' }));
    expect(await screen.findByText('LOGIN PAGE from=/dashboard/portal')).toBeInTheDocument();
  });

  it('studio user previewing the link → their own dashboard', async () => {
    auth.user = ADMIN;
    renderPay();
    fireEvent.click(await screen.findByRole('button', { name: 'Back to my bookings' }));
    expect(await screen.findByText('DASHBOARD PAGE')).toBeInTheDocument();
  });

  it('Hebrew wording', async () => {
    await setLanguage('he');
    auth.user = CLIENT;
    renderPay();
    expect(await screen.findByRole('button', { name: 'חזרה להזמנות שלי' })).toBeInTheDocument();
  });

  it('still open → Pay now stays the main action, back link is secondary', async () => {
    payRequest.status = 'sent';
    renderPay();
    expect(await screen.findByRole('button', { name: 'Pay now' })).toBeInTheDocument();
    // A plain link under Pay now, not a second button (audit C22).
    expect(screen.getByRole('link', { name: 'Sign in to see my bookings' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Sign in to see my bookings' })).toBeNull();
  });
});

describe('/quote/:token after accepting', () => {
  const quote = (status: 'sent' | 'accepted') => ({
    status, title: 'Family session', currency: 'ILS', shoot_date: '2026-11-20', valid_until: '2026-12-31',
    notes: null, deposit_percent: 30, total_minor: 100000, deposit_minor: 30000, balance_minor: 70000,
    accepted_at: null, client_name: 'Pat',
    lines: [{ id: 'l1', description: 'Session', qty: 1, unit_price_minor: 100000, line_total_minor: 100000, is_optional: false, is_selected: true }],
  });
  const renderQuote = () =>
    renderInApp(<PublicQuoteView token={QUOTE_TOKEN} />, {
      path: '/quote/:token', initialEntry: `/quote/${QUOTE_TOKEN}`, extraRoutes: DESTINATIONS,
    });

  it('open quote has no back link yet', async () => {
    rpc.mockResolvedValue({ data: quote('sent'), error: null });
    renderQuote();
    expect(await screen.findByRole('button', { name: 'Accept and pay deposit' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /my bookings/ })).not.toBeInTheDocument();
  });

  it('accepted, signed in → portal (next step still offered)', async () => {
    auth.user = CLIENT;
    rpc.mockResolvedValue({ data: quote('accepted'), error: null });
    renderQuote();
    expect(await screen.findByRole('button', { name: 'Continue your booking' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Back to my bookings' }));
    expect(await screen.findByText('PORTAL PAGE')).toBeInTheDocument();
  });

  it('accepted, signed out → login back to the portal', async () => {
    rpc.mockResolvedValue({ data: quote('accepted'), error: null });
    renderQuote();
    fireEvent.click(await screen.findByRole('button', { name: 'Sign in to see my bookings' }));
    expect(await screen.findByText('LOGIN PAGE from=/dashboard/portal')).toBeInTheDocument();
  });
});

describe('/enrol/complete job contract', () => {
  const PAY_PATH = `/pay/${'d'.repeat(48)}`;
  function mockFunctions(handlers: Record<string, { body: Record<string, unknown>; status?: number }>) {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      const handler = handlers[String(url).split('/functions/v1/')[1] ?? ''];
      if (!handler) return new Response('{}', { status: 404 });
      return new Response(JSON.stringify(handler.body), {
        status: handler.status ?? 200, headers: { 'Content-Type': 'application/json' },
      });
    }));
  }
  const renderSign = () =>
    renderInApp(<EnrolCompletePage />, {
      path: '/enrol/complete',
      initialEntry: `/enrol/complete?engagementId=${ENG}&wt=token-1`,
      extraRoutes: { ...DESTINATIONS, '/pay/:token': <p>PAY PAGE</p> },
    });

  it('signed: goes straight to the deposit payment', async () => {
    auth.user = CLIENT;
    mockFunctions({
      'get-waiver-engagement': { body: { alreadySigned: true, isJob: true } },
      'job-next-step': { body: { next: 'pay_deposit', payPath: PAY_PATH, amountMinor: 30000, currency: 'ILS' } },
    });
    renderSign();
    expect(await screen.findByText('PAY PAGE')).toBeInTheDocument();
  });

  it('signed, next step unavailable, signed out → login back to the portal (not /dashboard)', async () => {
    mockFunctions({
      'get-waiver-engagement': { body: { alreadySigned: true, isJob: true } },
      'job-next-step': { body: { error: 'token_mismatch' }, status: 403 },
    });
    renderSign();
    fireEvent.click(await screen.findByRole('button', { name: 'Sign in to see my bookings' }));
    expect(await screen.findByText('LOGIN PAGE from=/dashboard/portal')).toBeInTheDocument();
  });

  it('dance waiver keeps "Go to my dashboard" and no portal link', async () => {
    setTenant('dance');
    mockFunctions({ 'get-waiver-engagement': { body: { alreadySigned: true } } });
    renderSign();
    expect(await screen.findByRole('button', { name: 'Go to my dashboard' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /my account|my bookings/i })).not.toBeInTheDocument();
  });
});

describe('menu per vertical', () => {
  const ilTenant = { country: 'IL', payment_provider: 'grow' };
  // Before "tidy_menus" reaches the studio (the pages as they were), or after it (released).
  const paths = (vertical: VerticalId, roles: string[], released = false) =>
    buildNavSections(
      navigationConfig.filter(
        (item: NavItem) =>
          matchesProfile(item, profileForSkin(vertical)) &&
          matchesTenantFilter(item, ilTenant) &&
          (item.releaseId !== 'tidy_menus' || released) &&
          (item.retiredBy !== 'tidy_menus' || !released),
      ),
      roles,
    ).flatMap((section) => section.items.map((item) => item.path));

  const settingsTabs = [
    '/admin/settings', '/admin/settings?tab=profile', '/admin/settings?tab=business',
    '/admin/settings?tab=features', '/admin/import?from=settings', '/admin/settings?tab=locale', '/admin/settings?tab=payment',
    '/admin/settings?tab=invoicing', '/admin/settings?tab=legal', '/admin/settings?tab=security',
  ];
  // Daily pages first, set-once pages last (owner, 26 Dec 2026).
  const finance = [
    '/admin/finance', '/admin/finance/owed', '/admin/finance/payments', '/admin/finance/receipts', '/admin/finance/expenses', '/admin/finance/discounts', '/admin/finance/receipt-settings',
    // The Import page, a tab of Clients and of Finance (owner, 27 Dec 2026): the only import tab.
    '/admin/import?kind=money',
    // Old payments beside Import sheets (owner, 29 Dec 2026), for a studio with imported payments.
    '/admin/finance/old-payments',
    '/admin/finance/expenses/categories', '/admin/finance/accounts',
  ];
  const bookings = ['/admin/bookings/packages', '/admin/bookings/diary'];

  it('dance admin menu: Home, Leads, Students, Classes, Bookings, Shop, Finance, Settings, each with its pages as tabs', () => {
    expect(paths('dance-studio', ['tenant_admin'])).toEqual([
      '/admin',
      '/admin/leads', '/admin/leads/get', '/admin/leads/settings',
      '/admin/people', '/admin/people/families', '/admin/people/notifications', '/admin/import?kind=clients',
      '/admin/classes', '/admin/classes/levels', '/admin/classes/seasons', '/admin/classes/teachers', '/admin/classes/cards', '/admin/classes/health-funds',
      ...bookings,
      '/admin/shop/studio',
      ...finance,
      ...settingsTabs, '/admin/settings/waivers', '/admin/settings/your-columns', '/admin/settings/bundled-payments',
    ]);
  });

  it('photographer admin menu: Home, Leads, Clients, Shoots, Bookings, Photo shop, Finance, Settings; no family accounts or bundled payments', () => {
    expect(paths('photographer', ['tenant_admin'])).toEqual([
      '/admin',
      '/admin/leads', '/admin/leads/get', '/admin/leads/settings',
      '/admin/people', '/admin/people/notifications', '/admin/import?kind=clients',
      '/admin/projects', '/admin/projects/quotes',
      ...bookings,
      '/admin/shop/photos',
      ...finance,
      ...settingsTabs, '/admin/settings/waivers', '/admin/settings/your-columns',
    ]);
  });

  it('tidy menus: Settings opens on All settings, then every tab in its group, none taken away', () => {
    const settings = paths('photographer', ['tenant_admin'], true).filter((p) => p.startsWith('/admin/settings'));
    // Your plan shows only to a studio that sees its plan (useVisibleNav), so it is in the list here.
    expect(settings).toEqual([
      '/admin/settings', '/admin/settings?tab=profile', '/admin/settings?tab=business', '/admin/settings?tab=branding',
      '/admin/settings?tab=locale', '/admin/settings?tab=features', '/admin/settings/your-columns',
      '/admin/settings?tab=plan', '/admin/settings?tab=payment', '/admin/settings?tab=invoicing',
      '/admin/settings/waivers', '/admin/settings?tab=legal',
      '/admin/settings?tab=security',
    ]);
    const before = paths('photographer', ['tenant_admin']).filter((p) => p.startsWith('/admin/settings'));
    for (const page of before) expect(settings).toContain(page.replace(/^\/admin\/settings$/, '/admin/settings?tab=branding'));
  });

  it('photographer client sees the portal entry, worded "My bookings"', () => {
    expect(paths('photographer', ['account_holder'])).toEqual(['/', '/book', '/dashboard/portal']);
    expect(i18n.getFixedT('en', 'photographer')('nav.my_account')).toBe('My bookings');
    expect(i18n.getFixedT('he', 'photographer')('nav.my_account')).toBe('ההזמנות שלי');
    expect(i18n.getFixedT('en')('nav.my_account')).toBe('My account');
  });
});
