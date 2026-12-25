/**
 * Keeps the client journey walk (e2e/journeys) in step with the app (owner, 24 Dec 2026:
 * when a client journey changes, the walk must change with it, and not be forgotten).
 *
 * Every client route in router.tsx must have an entry in e2e/journeys/journey-routes.ts,
 * saying which addresses the walk opens for it or why it is left out. Adding, renaming or
 * removing a client page fails here until that list is updated.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { JOURNEY_ROUTES, STUDIO_ROUTE } from '../../e2e/journeys/journey-routes';

const router = readFileSync(resolve(__dirname, '../router.tsx'), 'utf8');
const routes = [...router.matchAll(/path:\s*["']([^"']*)["']/g)].map((m) => m[1]);
const clientRoutes = [...new Set(routes.filter((r) => !STUDIO_ROUTE.test(r)))];

function matches(pattern: string, address: string): boolean {
  const path = address.split(/[?#]/)[0].replace(/^\//, '');
  const want = pattern.replace(/^\//, '');
  const re = new RegExp(`^${want.split('/').map((s) => (s.startsWith(':') ? '[^/]+' : s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))).join('/')}$`);
  return re.test(path);
}

describe('client journey walk covers every client page', () => {
  it('finds the client routes', () => {
    expect(clientRoutes.length).toBeGreaterThan(20);
  });

  it.each(clientRoutes)('route "%s" is in journey-routes.ts', (route) => {
    expect(JOURNEY_ROUTES[route], `add "${route}" to apps/web/e2e/journeys/journey-routes.ts (walk it, or say why not)`).toBeDefined();
  });

  it('lists no route the app no longer has', () => {
    const stale = Object.keys(JOURNEY_ROUTES).filter((r) => !clientRoutes.includes(r));
    expect(stale, 'remove these from journey-routes.ts, or update them to the new address').toEqual([]);
  });

  it('opens addresses that belong to their route', () => {
    for (const [route, entry] of Object.entries(JOURNEY_ROUTES)) {
      if (!('walk' in entry)) continue;
      for (const address of entry.walk) expect(matches(route, address), `${address} is not ${route}`).toBe(true);
    }
  });
});

/**
 * Prevention for the 24 Dec 2026 outage: repeated walks used up Cloudflare's daily request
 * limit (shared by live and dev) and every live studio showed Error 1027. The walk may only
 * start by hand, with live off by default and a hard cap on pages.
 */
describe('client journey walk stays within Cloudflare\'s daily limit', () => {
  const workflow = readFileSync(resolve(__dirname, '../../../../.github/workflows/client-journeys.yml'), 'utf8');
  const triggers = workflow.slice(workflow.indexOf('\non:'), workflow.indexOf('\npermissions:'));

  it('starts only by hand', () => {
    expect(triggers).toMatch(/workflow_dispatch:/);
    expect(triggers).not.toMatch(/^\s+(push|pull_request|pull_request_target|schedule|workflow_run):/m);
  });

  it('looks at no live studio unless asked', () => {
    expect(workflow).toMatch(/live_studios:[\s\S]*?default: ""/);
  });

  it('has a hard cap on pages', () => {
    expect(workflow).toMatch(/JOURNEY_MAX_PAGES:/);
    const spec = readFileSync(resolve(__dirname, '../../e2e/journeys/client-journeys.spec.ts'), 'utf8');
    expect(spec).toMatch(/takePage\(\)/);
  });
});

