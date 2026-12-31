// @vitest-environment jsdom
/**
 * Prevention for #1317: after signing a contract, "Go to your client portal" sent a signed-out
 * client to /login, but the flow test passed because its portal was a plain stub page. Flow tests
 * now meet the real sign-in guard wherever the real app has one:
 *  - renderInApp wraps each destination stub in the guard router.tsx gives that path;
 *  - a hand-built test router that goes from a public page to a signed-in page is listed here.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, screen } from '@testing-library/react';
import { useNavigate } from 'react-router-dom';
import { renderInApp, setLanguage, setTenant, FAKE_TENANT_ID } from './helpers/verticalHarness';
import { GUARDED_ROUTES, guardFor } from './helpers/realRouteGuards';

vi.mock('@/hooks/useTenant', async () => (await import('./helpers/fakeTenantState')).tenantHookMock());
vi.mock('@/hooks/useLanguage', async () => (await import('./helpers/fakeTenantState')).languageHookMock());
const auth = vi.hoisted(() => ({ user: null as null | Record<string, unknown> }));
vi.mock('@/hooks/useCurrentUser', () => ({
  useCurrentUser: () => ({ user: auth.user, isLoading: false, isProfileChecked: true }),
}));
vi.mock('@/lib/supabase', () => ({
  supabase: {
    auth: {
      getSession: async () => ({ data: { session: null } }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }),
    },
    rpc: async () => ({ data: true, error: null }),
    from: vi.fn(),
    functions: { invoke: vi.fn() },
  },
}));

function GoToPortal() {
  const navigate = useNavigate();
  return <button type="button" onClick={() => void navigate('/dashboard/portal')}>Go</button>;
}

async function pressGo() {
  await setLanguage('en');
  setTenant('photographer');
  renderInApp(<GoToPortal />, { path: '/enrol/complete', extraRoutes: { '/dashboard/portal': <p>PORTAL PAGE</p> } });
  fireEvent.click(screen.getByRole('button', { name: 'Go' }));
}

describe('public pages meet the real sign-in (#1317)', () => {
  it('reads every kind of sign-in guard from router.tsx', () => {
    expect(new Set(GUARDED_ROUTES.values())).toEqual(
      new Set(['AdminRoute', 'TeacherRoute', 'ParentRoute', 'SuperAdminRoute', 'StudentRoute']),
    );
    expect(guardFor('/dashboard/portal')).toBe('ParentRoute');
    expect(guardFor('/photos/:id')).toBe('ParentRoute');
    expect(guardFor('/admin/finance')).toBe('AdminRoute');
    expect(guardFor('/enrol/complete')).toBeNull();
  });

  it('a signed-out visitor sent to a stubbed portal lands on the sign-in page, as in the app', async () => {
    auth.user = null;
    await pressGo();
    expect(await screen.findByTestId('location')).toHaveTextContent('/login');
    expect(screen.queryByText('PORTAL PAGE')).not.toBeInTheDocument();
  });

  it("the studio's signed-in client reaches the stubbed portal", async () => {
    auth.user = { id: 'u1', email: 'client@example.com', role: ['account_holder'], tenant_id: FAKE_TENANT_ID };
    await pressGo();
    expect(await screen.findByText('PORTAL PAGE')).toBeInTheDocument();
  });

  it("another studio's login does not get in", async () => {
    auth.user = { id: 'u2', email: 'client@example.com', role: ['account_holder'], tenant_id: 'another-studio' };
    await pressGo();
    expect(await screen.findByTestId('location')).toHaveTextContent('/login');
  });

  it('hand-built test routers from a public page to a signed-in page are known', () => {
    // Each of these was read: the user it renders for would get in, or the page under test is
    // mounted at every path itself.
    const ON_PURPOSE: Record<string, string> = {
      'booking-deposit.test.tsx': 'mounts the page under test at each path',
      'package-booking-mode.test.tsx': 'mounts the page under test at each path',
      'enrolment-intent-loop.test.tsx': 'renders for a signed-in parent of this studio',
      'confirm-shoot-request.test.tsx': 'admin page to admin page',
      'keyboard-place.test.tsx': 'admin page to admin page',
    };
    const dir = resolve(__dirname);
    const found: string[] = [];
    for (const file of readdirSync(dir).filter((f) => f.endsWith('.tsx'))) {
      const src = readFileSync(join(dir, file), 'utf8');
      const routes = [...src.matchAll(/<Route path="([^"]+)" element=\{([^\n]{0,80})/g)];
      const hasPublic = routes.some(([, p]) => p !== '*' && !guardFor(p));
      const unguarded = routes.some(([, p, el]) => guardFor(p) && !/^<\w+Route>/.test(el));
      if (hasPublic && unguarded) found.push(file);
    }
    expect(found.filter((f) => !ON_PURPOSE[f])).toEqual([]);
  });
});
