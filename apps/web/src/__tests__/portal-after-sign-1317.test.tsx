/**
 * #1317: after signing a contract from the emailed link, "Go to your client portal" opened the
 * sign-in page with no word of why. The client has no session on the signing link. Now the
 * server makes the client's own sign-in link once the contract is signed (like "Go to my page"
 * in the booking email), and the page says to sign in when none could be made.
 */
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { CLIENT_PORTAL_PATH } from '@shared/appPaths';
import {
  AFTER_SIGN_SIGN_INS_PER_DAY,
  resolveJobNextStep,
  type JobNextStepDeps,
} from '../../../../supabase/functions/_shared/jobs/booking-next-steps.ts';
import { safeSignInPath } from '@/features/jobs/lib/bookingFlowPaths';

const ENG = '11111111-1111-4111-8111-111111111111';
const TOKEN = 'a'.repeat(43);
const SIGN_IN = `/signin#t=${TOKEN}`;
const token = { eid: ENG, em: 'Pat@Example.test' };

function deps(over: Partial<JobNextStepDeps> = {}): JobNextStepDeps {
  return {
    loadJob: vi.fn(async () => ({ personId: 'p1', signed: true })),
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
    expect(await resolveJobNextStep(d, { token, requestedEngagementId: ENG })).toEqual({
      ok: true, next: 'portal', portalPath: CLIENT_PORTAL_PATH, signInPath: SIGN_IN, reason: 'no_deposit',
    });
    expect(d.mintSignInPath).toHaveBeenCalledWith(ENG, 'pat@example.test');
  });

  it('refusal: no sign-in before the contract is signed, for another job or another email', async () => {
    const unsigned = deps({ loadJob: vi.fn(async () => ({ personId: 'p1', signed: false })) });
    expect(await resolveJobNextStep(unsigned, { token, requestedEngagementId: ENG })).not.toHaveProperty('signInPath');
    expect(unsigned.mintSignInPath).not.toHaveBeenCalled();

    const otherJob = deps();
    await resolveJobNextStep(otherJob, { token: { ...token, eid: 'other' }, requestedEngagementId: ENG });
    const otherEmail = deps({ allowedEmails: vi.fn(async () => new Set(['someone@else.test'])) });
    await resolveJobNextStep(otherEmail, { token, requestedEngagementId: ENG });
    expect(otherJob.mintSignInPath).not.toHaveBeenCalled();
    expect(otherEmail.mintSignInPath).not.toHaveBeenCalled();
  });

  it('an unpaid deposit still comes first, with no sign-in made', async () => {
    const d = deps({
      loadAcceptedQuoteResult: vi.fn(async () => ({ deposit_minor: 100, payment_request_ids: ['r1'] })),
      loadRequests: vi.fn(async () => [{ id: 'r1', engagement_id: ENG, status: 'pending', public_token: 'f'.repeat(32), amount_minor: 100, currency: 'ILS' }]),
    });
    expect(await resolveJobNextStep(d, { token, requestedEngagementId: ENG })).toMatchObject({ next: 'pay_deposit' });
    expect(d.mintSignInPath).not.toHaveBeenCalled();
  });

  it('failure: when no link can be made (or making it throws), the portal step goes without one', async () => {
    for (const mint of [vi.fn(async () => null), vi.fn(async () => { throw new Error('auth down'); })]) {
      const step = await resolveJobNextStep(deps({ mintSignInPath: mint }), { token, requestedEngagementId: ENG });
      expect(step).toEqual({ ok: true, next: 'portal', portalPath: CLIENT_PORTAL_PATH, reason: 'no_deposit' });
    }
  });

  it('second press: the day\'s limit is a small number, and the server checks it before minting', async () => {
    expect(AFTER_SIGN_SIGN_INS_PER_DAY).toBeGreaterThan(0);
    expect(AFTER_SIGN_SIGN_INS_PER_DAY).toBeLessThanOrEqual(5);
    const { readFileSync } = await import('node:fs');
    const { resolve } = await import('node:path');
    const src = readFileSync(resolve(__dirname, '../../../../supabase/functions/job-next-step/index.ts'), 'utf8');
    const mint = src.slice(src.indexOf('mintSignInPath:'));
    expect(mint.indexOf('AFTER_SIGN_SIGN_INS_PER_DAY')).toBeLessThan(mint.indexOf('newClientSignInLink('));
    expect(mint.indexOf('ensureClientLogin(')).toBeLessThan(mint.indexOf('newClientSignInLink('));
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
