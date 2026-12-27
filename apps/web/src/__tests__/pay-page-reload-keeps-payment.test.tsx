// @vitest-environment jsdom
/**
 * Bug 24 Dec 2026: a guest's payment page was slow, they reloaded it, and it came back without
 * their payment ("sign in to continue"). The page takes the secure token out of the address bar
 * once it opens; a reload then had no token. Now the token is kept for this tab first, so a
 * reload opens the same payment again.
 * Run: pnpm -C apps/web test pay-page-reload-keeps-payment
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

vi.mock('@/features/enrolment/components/TokenCompletionView', () => ({
  TokenCompletionView: ({ effectiveToken }: { effectiveToken: string }) => <div>token view {effectiveToken}</div>,
}));
vi.mock('@/features/enrolment/components/AuthenticatedCompletionView', () => ({
  AuthenticatedCompletionView: () => <div>sign in to continue</div>,
}));

import EnrolPayPage from '@/pages/EnrolPayPage';
import { keepPayLinkToken, keptPayLinkToken } from '@/features/enrolment/lib/payLinkToken';
import { sessionStore } from '@/lib/browserStorage';

function open(url: string) {
  return render(
    <MemoryRouter initialEntries={[url]}>
      <Routes>
        <Route path="/enrol/pay/:engagementId" element={<EnrolPayPage />} />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  cleanup();
  for (const k of sessionStore.keys()) sessionStore.removeItem(k);
});

describe('reloading the payment page keeps the payment', () => {
  it('a reload with the token gone from the address opens the same payment', () => {
    keepPayLinkToken('eng-1', 'tok-abc');
    open('/enrol/pay/eng-1');
    expect(screen.getByText('token view tok-abc')).toBeTruthy();
    expect(screen.queryByText('sign in to continue')).toBeNull();
  });

  it("another place's kept token is never used", () => {
    keepPayLinkToken('eng-1', 'tok-abc');
    open('/enrol/pay/eng-2');
    expect(screen.getByText('sign in to continue')).toBeTruthy();
  });

  it('a token in the address still wins', () => {
    keepPayLinkToken('eng-1', 'tok-old');
    open('/enrol/pay/eng-1?t=tok-new');
    expect(screen.getByText('token view tok-new')).toBeTruthy();
  });

  it('the payment page keeps the token before taking it out of the address', async () => {
    const src = (await import('node:fs')).readFileSync(
      'src/features/enrolment/components/TokenCompletionView.tsx',
      'utf8',
    );
    const keep = src.indexOf('keepPayLinkToken(engagementId, tokenInUrl)');
    const strip = src.indexOf("next.delete('t')");
    expect(keep).toBeGreaterThan(0);
    expect(keep).toBeLessThan(strip);
    expect(keptPayLinkToken(undefined)).toBeNull();
  });
});
