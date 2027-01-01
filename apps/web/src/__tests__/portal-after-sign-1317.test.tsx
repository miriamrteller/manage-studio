/**
 * #1317: after signing a contract from the emailed link, "Go to your client portal" opened the
 * sign-in page with no word of why. The client has no session on the signing link. Now the
 * server makes the client's own sign-in link once the contract is signed (like "Go to my page"
 * in the booking email), and the page says to sign in when none could be made.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { CLIENT_PORTAL_PATH } from '@shared/appPaths';
import {
  AFTER_SIGN_LINK_TTL_SECONDS,
  AFTER_SIGN_SIGN_INS_PER_DAY,
  AFTER_SIGN_WINDOW_MINUTES,
  resolveJobNextStep,
  type JobNextStepDeps,
} from '../../../../supabase/functions/_shared/jobs/booking-next-steps.ts';
import { safeSignInPath } from '@/features/jobs/lib/bookingFlowPaths';
import { claimOneTimeLink, isOneTimeLink, ONE_TIME_LINK_MAX_SECONDS } from '../../../../supabase/functions/_shared/client-login.ts';

const ENG = '11111111-1111-4111-8111-111111111111';
const TOKEN = 'a'.repeat(43);
const SIGN_IN = `/signin#t=${TOKEN}`;
const token = { eid: ENG, em: 'Pat@Example.test' };
const NOW = Date.parse('2026-12-31T10:00:00Z');
const minutesAgo = (m: number) => new Date(NOW - m * 60_000).toISOString();

function deps(over: Partial<JobNextStepDeps> = {}): JobNextStepDeps {
  return {
    loadJob: vi.fn(async () => ({ personId: 'p1', signedAt: minutesAgo(1) })),
    allowedEmails: vi.fn(async () => new Set(['pat@example.test'])),
    loadAcceptedQuoteResult: vi.fn(async () => null),
    loadRequests: vi.fn(async () => []),
    mintSignInPath: vi.fn(async () => SIGN_IN),
    ...over,
  };
}

describe('job-next-step gives a signed client their own sign-in (#1317)', () => {
  it('signed contract → portal with a sign-in link for the token\'s own email', async () => {
    const d = deps();
    expect(await resolveJobNextStep(d, { token, requestedEngagementId: ENG, now: NOW })).toEqual({
      ok: true, next: 'portal', portalPath: CLIENT_PORTAL_PATH, signInPath: SIGN_IN, reason: 'no_deposit',
    });
    expect(d.mintSignInPath).toHaveBeenCalledWith(ENG, 'pat@example.test');
  });

  it('refusal: no sign-in before the contract is signed, for another job or another email', async () => {
    const unsigned = deps({ loadJob: vi.fn(async () => ({ personId: 'p1', signedAt: null })) });
    expect(await resolveJobNextStep(unsigned, { token, requestedEngagementId: ENG, now: NOW })).not.toHaveProperty('signInPath');
    expect(unsigned.mintSignInPath).not.toHaveBeenCalled();

    const otherJob = deps();
    await resolveJobNextStep(otherJob, { token: { ...token, eid: 'other' }, requestedEngagementId: ENG, now: NOW });
    const otherEmail = deps({ allowedEmails: vi.fn(async () => new Set(['someone@else.test'])) });
    await resolveJobNextStep(otherEmail, { token, requestedEngagementId: ENG, now: NOW });
    expect(otherJob.mintSignInPath).not.toHaveBeenCalled();
    expect(otherEmail.mintSignInPath).not.toHaveBeenCalled();
  });

  it('refusal: a signing link opened again later (or forwarded) is no way to sign in', async () => {
    for (const signedAt of [minutesAgo(AFTER_SIGN_WINDOW_MINUTES + 1), minutesAgo(60 * 24 * 3), 'not a date', minutesAgo(-10)]) {
      const d = deps({ loadJob: vi.fn(async () => ({ personId: 'p1', signedAt })) });
      expect(await resolveJobNextStep(d, { token, requestedEngagementId: ENG, now: NOW })).not.toHaveProperty('signInPath');
      expect(d.mintSignInPath).not.toHaveBeenCalled();
    }
    const justNow = deps({ loadJob: vi.fn(async () => ({ personId: 'p1', signedAt: minutesAgo(AFTER_SIGN_WINDOW_MINUTES - 1) })) });
    expect(await resolveJobNextStep(justNow, { token, requestedEngagementId: ENG, now: NOW })).toHaveProperty('signInPath', SIGN_IN);
  });

  it('an unpaid deposit still comes first, with no sign-in made', async () => {
    const d = deps({
      loadAcceptedQuoteResult: vi.fn(async () => ({ deposit_minor: 100, payment_request_ids: ['r1'] })),
      loadRequests: vi.fn(async () => [{ id: 'r1', engagement_id: ENG, status: 'pending', public_token: 'f'.repeat(32), amount_minor: 100, currency: 'ILS' }]),
    });
    expect(await resolveJobNextStep(d, { token, requestedEngagementId: ENG, now: NOW })).toMatchObject({ next: 'pay_deposit' });
    expect(d.mintSignInPath).not.toHaveBeenCalled();
  });

  it('failure: when no link can be made (or making it throws), the portal step goes without one', async () => {
    for (const mint of [vi.fn(async () => null), vi.fn(async () => { throw new Error('auth down'); })]) {
      const step = await resolveJobNextStep(deps({ mintSignInPath: mint }), { token, requestedEngagementId: ENG, now: NOW });
      expect(step).toEqual({ ok: true, next: 'portal', portalPath: CLIENT_PORTAL_PATH, reason: 'no_deposit' });
    }
  });

  it('second press: the day\'s limit is a small number, and the server checks it before minting', async () => {
    expect(AFTER_SIGN_SIGN_INS_PER_DAY).toBeGreaterThan(0);
    expect(AFTER_SIGN_SIGN_INS_PER_DAY).toBeLessThanOrEqual(5);
    const src = readFileSync(resolve(__dirname, '../../../../supabase/functions/job-next-step/index.ts'), 'utf8');
    const mint = src.slice(src.indexOf('mintSignInPath:'));
    expect(mint.indexOf('AFTER_SIGN_SIGN_INS_PER_DAY')).toBeLessThan(mint.indexOf('newClientSignInLink('));
    expect(mint.indexOf('ensureClientLogin(')).toBeLessThan(mint.indexOf('newClientSignInLink('));
  });

  it('the link made after signing is short and one-time; booking-email links are not', () => {
    expect(AFTER_SIGN_LINK_TTL_SECONDS).toBeLessThanOrEqual(ONE_TIME_LINK_MAX_SECONDS);
    const created = '2026-12-31T10:00:00Z';
    expect(isOneTimeLink(created, new Date(Date.parse(created) + AFTER_SIGN_LINK_TTL_SECONDS * 1000).toISOString())).toBe(true);
    expect(isOneTimeLink(created, '2027-01-03T10:00:00Z')).toBe(false);
    const src = readFileSync(resolve(__dirname, '../../../../supabase/functions/job-next-step/index.ts'), 'utf8');
    expect(src).toMatch(/ttlSeconds: AFTER_SIGN_LINK_TTL_SECONDS/);
  });

  it('second press: a one-time link opens once, and two at the same time get one between them', async () => {
    let lastUsed: string | null = null;
    const service = {
      from: () => {
        const filters: Record<string, unknown> = {};
        let patch: Record<string, unknown> = {};
        const chain = {
          update: (p: Record<string, unknown>) => { patch = p; return chain; },
          eq: (k: string, v: unknown) => { filters[k] = v; return chain; },
          is: (k: string, v: unknown) => { filters[`is:${k}`] = v; return chain; },
          select: async () => {
            const matches = filters.id === 'l1' && (!('is:last_used_at' in filters) || lastUsed === null);
            if (matches) lastUsed = patch.last_used_at as string;
            return { data: matches ? [{ id: 'l1' }] : [], error: null };
          },
        };
        return chain;
      },
    };
    const both = await Promise.all([claimOneTimeLink(service as never, 'l1'), claimOneTimeLink(service as never, 'l1')]);
    expect(both.filter(Boolean)).toHaveLength(1);
    expect(await claimOneTimeLink(service as never, 'l1')).toBe(false);

    // The link is claimed before any session is made, and a used one-time link is refused first.
    const src = readFileSync(resolve(__dirname, '../../../../supabase/functions/_shared/client-login.ts'), 'utf8');
    const open = src.slice(src.indexOf('export async function openClientSignInLink'));
    expect(open.indexOf('oneTime && link.last_used_at')).toBeGreaterThan(0);
    expect(open.indexOf('claimOneTimeLink(service')).toBeLessThan(open.indexOf('sessionForStudioLogin(service'));
  });

  it('the page follows only a real sign-in link shape', () => {
    expect(safeSignInPath(SIGN_IN)).toBe(SIGN_IN);
    for (const bad of ['https://evil.test/signin#t=' + TOKEN, '/signin?t=' + TOKEN, '/signin#t=short', '//signin#t=' + TOKEN, null]) {
      expect(safeSignInPath(bad)).toBeNull();
    }
  });
});

// --- The page -----------------------------------------------------------------------------

const currentUser = vi.hoisted(() => ({ user: null as null | { role: string[] } }));
vi.mock('@/hooks/useCurrentUser', () => ({ useCurrentUser: () => ({ user: currentUser.user, isLoading: false }) }));
const nextStep = vi.hoisted(() => ({ value: null as unknown }));
vi.mock('@/features/jobs/services/jobNextStepService', () => ({ fetchJobNextStep: () => Promise.resolve(nextStep.value) }));

import { JobAfterSignNextStep } from '@/features/jobs/components/JobAfterSignNextStep';

function Where() {
  const loc = useLocation();
  return <p data-testid="where">{loc.pathname + loc.hash}|{JSON.stringify(loc.state ?? null)}</p>;
}

function renderPage() {
  render(
    <MemoryRouter initialEntries={['/enrol/complete']}>
      <Routes>
        <Route path="/enrol/complete" element={<JobAfterSignNextStep engagementId={ENG} waiverToken="wt" fallback={null} />} />
        <Route path="*" element={<Where />} />
      </Routes>
    </MemoryRouter>,
  );
}

describe('"Go to your client portal" after signing (#1317)', () => {
  beforeEach(() => { currentUser.user = null; });

  it('a guest with a sign-in link opens it (lands in the portal signed in)', async () => {
    nextStep.value = { next: 'portal', portalPath: CLIENT_PORTAL_PATH, signInPath: SIGN_IN };
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Go to your client portal' }));
    expect(screen.getByTestId('where').textContent).toBe(`${SIGN_IN}|null`);
  });

  it('a guest with no link is told to sign in, and the sign-in page returns to the portal', async () => {
    nextStep.value = { next: 'portal', portalPath: CLIENT_PORTAL_PATH };
    renderPage();
    expect(await screen.findByText('Please sign in first to see it.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Sign in to my account' }));
    expect(screen.getByTestId('where').textContent).toBe(`/login|${JSON.stringify({ from: CLIENT_PORTAL_PATH })}`);
  });

  it('a signed-in client goes straight to the portal; the studio keeps its own session', async () => {
    nextStep.value = { next: 'portal', portalPath: CLIENT_PORTAL_PATH, signInPath: SIGN_IN };
    currentUser.user = { role: ['parent'] };
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Go to your client portal' }));
    expect(screen.getByTestId('where').textContent).toBe(`${CLIENT_PORTAL_PATH}|null`);
  });

  it('a studio admin checking the link is never signed in as the client', async () => {
    nextStep.value = { next: 'portal', portalPath: CLIENT_PORTAL_PATH, signInPath: SIGN_IN };
    currentUser.user = { role: ['tenant_admin'] };
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Go to your client portal' }));
    expect(screen.getByTestId('where').textContent).toBe('/dashboard|null');
  });
});
